import { useEffect, useRef } from "react";
import { useNodes } from "@containerlab/clab-ui";
import type { ClabUiRuntime, HostRuntimeContainer } from "@containerlab/clab-ui/host";
import { applyRuntimeEdgeStatsToGraph } from "@containerlab/clab-ui/session";
import { api, HttpError } from "../api/client";
import type { AppClabUiHost } from "../host/createHost";
import { nodeStatsEvent } from "../host/nodeStats";
import { isPageVisible, onPageVisibility } from "../host/pageVisible";
import { refreshSnapshotQuietly } from "../host/refreshSnapshot";
import { publishRuntimeContainers } from "../host/runtimeStore";
import { DEMO_MODE, type OpenLabTab } from "../lifecycle/types";
import type { useTabManager } from "./useTabManager";

type Tabs = ReturnType<typeof useTabManager>;

/**
 * Feed clab-ui its native runtime-container contract. Its public runtime
 * updater maps interface state/counters onto links and traffic annotations;
 * keeping this here avoids duplicating any canvas rendering in Netlab UI.
 */
export function useRuntimePolling({ host, runtime, sessionId, openTabs, activeTabId, activateLabTab }: {
  host: AppClabUiHost;
  runtime: ClabUiRuntime;
} & Pick<Tabs, "sessionId" | "openTabs" | "activeTabId" | "activateLabTab">) {
  const canvasNodes = useNodes();
  const canvasNodesRef = useRef(canvasNodes);
  canvasNodesRef.current = canvasNodes;

  useEffect(() => {
    if (!sessionId || DEMO_MODE) return;
    const activeLab = openTabs.find((tab): tab is OpenLabTab => tab.id === activeTabId && tab.kind === "topology");
    const labName = activeLab?.topologyRef?.labName ?? "";
    let cancelled = false;
    let running = false;
    let reestablishing = false;
    let lastStateSignature: string | null = null;
    const update = async () => {
      // Each sample runs a command in every container of the lab: not for a tab nobody sees.
      if (running || !isPageVisible()) return;
      running = true;
      try {
        const sample = await api.getRuntime(sessionId);
        const containers = sample as HostRuntimeContainer[];
        if (cancelled) return;
        host.setRuntimeContainers(containers);
        publishRuntimeContainers(sample);
        host.emitTopoViewerEvent(nodeStatsEvent(sample, 3));
        runtime.session.setContext({ runtimeContainers: containers });
        // clab-ui only assigns the link-up/link-down edge classes when it can
        // consult the topology node map (to special-case bridges/host/mgmt-net
        // endpoints); without it every edge keeps its neutral gray class even
        // while interface states are known. /api/runtime is session-scoped, so
        // the containers' own labName is the authoritative lab key.
        const topologyNodes: Record<string, { kind?: string }> = {};
        for (const node of canvasNodesRef.current) {
          const device = (node.data as { device?: unknown } | undefined)?.device;
          topologyNodes[node.id] = device === "bridge" ? { kind: "bridge" } : {};
        }
        applyRuntimeEdgeStatsToGraph(containers, {
          currentLabName: containers[0]?.labName ?? labName,
          topology: { nodes: topologyNodes },
        });
        // Node state dots are baked into the snapshot server-side, so a
        // deploy/destroy would keep showing stale dots until a manual page
        // reload. Re-request the snapshot whenever a container state flips.
        const signature = containers.map((c) => `${c.name}=${c.state}`).sort().join(",");
        if (lastStateSignature !== null && signature !== lastStateSignature) {
          void refreshSnapshotQuietly(runtime.session);
        }
        lastStateSignature = signature;
      } catch (err) {
        // The backend's session store is in-memory and process-local — a
        // dev-server reload/restart wipes it while this tab keeps polling
        // with the now-unknown sessionId. Re-activate the lab tab to mint a
        // fresh session instead of 404ing forever; the effect re-runs (deps
        // include sessionId) once the new id lands, replacing this interval.
        if (err instanceof HttpError && err.status === 404 && !reestablishing && activeLab) {
          reestablishing = true;
          void activateLabTab(activeLab, { skipDisposeCurrent: true });
        }
        // Otherwise: a stopped/non-clab lab simply has no live telemetry.
      } finally {
        running = false;
      }
    };
    void update();
    const timer = window.setInterval(() => void update(), 3000);
    const stopWatching = onPageVisibility(() => void update());
    return () => {
      cancelled = true;
      stopWatching();
      host.setRuntimeContainers([]);
      publishRuntimeContainers([]);
      window.clearInterval(timer);
    };
  }, [activateLabTab, activeTabId, host, openTabs, runtime, sessionId]);
}
