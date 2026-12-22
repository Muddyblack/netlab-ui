import type { ClabUiTopoViewerEvent, HostNodeStatsSample } from "@containerlab/clab-ui/host";
import type { RuntimeContainer } from "./runtimeStore";

/**
 * clab-ui's CPU and memory message for the canvas (**Lab Settings → Appearance → CPU usage on nodes**) and the
 * node panel, built from the runtime poll. Its message type is not part of the published event union.
 */
export function nodeStatsEvent(containers: RuntimeContainer[], intervalSeconds: number): ClabUiTopoViewerEvent {
  const nodes = containers.flatMap(({ name, nodeName, state, usage }) => {
    if (state !== "running" || !usage) return [];
    return [{
      name,
      nodeName,
      memoryBytes: usage.memoryBytes,
      memoryLimitBytes: usage.memoryLimitBytes ?? undefined,
      pids: usage.pids ?? undefined,
      cpuPercent: usage.cpuPercent ?? undefined
    }];
  });
  const sample: HostNodeStatsSample = { time: new Date().toISOString(), intervalSeconds, nodes };
  const message = { type: "node-stats-update", data: nodes.length ? { sample } : { clear: true } };
  return message as unknown as ClabUiTopoViewerEvent;
}
