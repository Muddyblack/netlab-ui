import { labNodeRunState, labRunState, parseDockerUptime, type LabOverviewCard } from "@containerlab/clab-ui/workspace/state";

import type { LabFileEntry } from "../api/client";
import type { RunningLabInfo, RunningLabsStatus } from "../hooks/useAppData";
import { runningLabMatches, runningLabTopologyPath } from "./runningMatch";

/** Docker's words for the states clab-ui knows ("Up 2 minutes" is running). */
function containerState(status: string | undefined): { state: string; status: string } {
  const text = status ?? "";
  if (/paused/i.test(text)) return { state: "paused", status: text };
  return { state: /^up|running|healthy/i.test(text) ? "running" : "exited", status: text };
}

function runningPart(info: RunningLabInfo): Pick<LabOverviewCard, "state" | "nodeCount" | "readyCount" | "nodes" | "startedAt" | "uptimePrecisionMs"> {
  const containers = Object.entries(info.nodes ?? {}).map(([name, node]) => [name, containerState(node?.status)] as const);
  const nodes = Object.fromEntries(containers.map(([name, container]) => [name, labNodeRunState(container)]));
  const uptimes = containers.map(([, container]) => parseDockerUptime(container.status)).filter((uptime) => uptime !== undefined);
  const oldest = uptimes.sort((a, b) => b.ms - a.ms)[0];
  return {
    // netlab keeps a record of a deploy that failed: no node came up.
    state: containers.length ? labRunState(containers.map(([, container]) => container)) : "failed",
    nodeCount: containers.length,
    readyCount: Object.values(nodes).filter((state) => state === "ready").length,
    nodes,
    ...(oldest ? { startedAt: Date.now() - oldest.ms, uptimePrecisionMs: oldest.precisionMs } : {})
  };
}

const NOT_RUNNING = { state: "undeployed", nodeCount: 0, readyCount: 0, nodes: {} } as const;

/** netlab names a lab without a name after its folder, so several files in one folder need their own. */
function cardName({ path, labName }: { path: string; labName: string }): string {
  const file = path.split("/").pop() ?? path;
  return /^topology\.ya?ml$/i.test(file) ? labName : file.replace(/\.ya?ml$/i, "");
}

function card(file: Pick<LabFileEntry, "path" | "labName" | "topologyRef"> & { shared?: boolean }, info?: RunningLabInfo): LabOverviewCard {
  return {
    id: `local::${file.path}`,
    endpointId: "local",
    endpointLabel: "local",
    name: cardName(file),
    path: file.path,
    topologyRef: file.topologyRef as LabOverviewCard["topologyRef"],
    shared: file.shared ?? false,
    canDeploy: !info,
    canDestroy: Boolean(info),
    ...(info ? { labName: info.name ?? file.labName, owner: info.owner, ...runningPart(info) } : NOT_RUNNING)
  };
}

/** Every lab as a card: the topology files of the workspaces, and running labs that live elsewhere. */
export function labOverviewCards(files: LabFileEntry[], running: RunningLabsStatus): LabOverviewCard[] {
  const instances = Object.values(running);
  const matched = new Set<RunningLabInfo>();
  const cards = files.map((file) => {
    const info = instances.find((instance) => runningLabMatches(instance, file.path, file.labName));
    if (info) matched.add(info);
    return card(file, info);
  });
  for (const [id, info] of Object.entries(running)) {
    if (matched.has(info)) continue;
    const path = runningLabTopologyPath(info);
    const labName = info.name ?? id;
    if (path) {
      const topologyRef = { topologyId: `standalone:local::${path}`, labName, yamlPath: path, source: "standalone" };
      cards.push({ ...card({ path, labName, topologyRef }, info), name: labName });
    } else {
      // netlab's record does not say which file: it can be seen here, and cleaned up under Running Labs.
      cards.push({ id: `local::${id}`, endpointId: "local", endpointLabel: "local", name: labName, labName, owner: info.owner, shared: false, canDeploy: false, canDestroy: false, ...runningPart(info) });
    }
  }
  return cards;
}
