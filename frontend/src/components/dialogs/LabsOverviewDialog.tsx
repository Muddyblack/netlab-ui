import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { Dialog } from "@mui/material";
import type { TopologyRef } from "@containerlab/clab-ui/session";
import { nextLabUsage, type LabOverviewCard, type LabUsage, type WatchLabUsage } from "@containerlab/clab-ui/workspace/state";

import { api, type LabFileEntry } from "../../api/client";
import type { RunningLabsStatus } from "../../hooks/useAppData";
import type { ExplorerActionCallbacks } from "../../hooks/useExplorerController";
import { labOverviewCards } from "../../host/labOverviewCards";
import { isPageVisible } from "../../host/pageVisible";
import { forwardExplorerCallbacks } from "../../host/vscodeExplorerBridge";
import { inVscode } from "../../host/vscodeWindow";

const LabsOverview = lazy(() => import("@containerlab/clab-ui/workspace/overview").then((m) => ({ default: m.LabsOverview })));

const USAGE_INTERVAL_MS = 5000;

/** Asks for a lab's CPU and memory while its card is in view. */
const watchUsage: WatchLabUsage = (card, listener) => {
  let usage: LabUsage | undefined;
  let stopped = false;
  let busy = false;
  const load = async () => {
    if (busy || !card.path || !isPageVisible()) return;
    busy = true;
    try {
      const nodes = await api.labUsage(card.path);
      if (stopped) return;
      if (!nodes.length) {
        listener({ status: "unavailable" });
        return;
      }
      usage = nextLabUsage(usage, {
        time: new Date().toISOString(),
        intervalSeconds: USAGE_INTERVAL_MS / 1000,
        nodes: nodes.map(({ cpuPercent, memoryLimitBytes, pids, ...node }) => ({
          ...node,
          cpuPercent: cpuPercent ?? undefined,
          memoryLimitBytes: memoryLimitBytes ?? undefined,
          pids: pids ?? undefined
        }))
      });
      listener({ status: "live", usage });
    } catch {
      if (!stopped && !usage) listener({ status: "unavailable" });
    } finally {
      busy = false;
    }
  };
  listener({ status: "pending" });
  void load();
  const timer = window.setInterval(() => void load(), USAGE_INTERVAL_MS);
  return () => {
    stopped = true;
    window.clearInterval(timer);
  };
};

const loadSources = async (card: LabOverviewCard) => (card.path ? api.labThumbnail(card.path) : undefined);

interface LabsOverviewDialogProps {
  open: boolean;
  onClose: () => void;
  labFiles: LabFileEntry[];
  running: RunningLabsStatus;
  /** The explorer's actions: a card does what the same lab's explorer entry does. */
  actions: ExplorerActionCallbacks;
}

/** Every lab as a card with a drawing of its topology, its state and its live CPU and memory. */
export function LabsOverviewDialog({ open, onClose, labFiles, running, actions }: LabsOverviewDialogProps) {
  const cards = useMemo(() => (open ? labOverviewCards(labFiles, running) : []), [open, labFiles, running]);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!open) return undefined;
    return api.subscribeEvents((event) => {
      if (event.type === "files") setRevision((current) => current + 1);
    });
  }, [open]);

  const run = useCallback((card: LabOverviewCard, action?: "deployLab" | "destroyLab") => {
    const ref = card.topologyRef as TopologyRef | undefined;
    if (!ref) return;
    onClose();
    void (async () => {
      // In VS Code the action belongs in the lab's own tab, as from the sidebar.
      const callbacks = inVscode() ? forwardExplorerCallbacks(actions) : actions;
      await callbacks.openLab(ref);
      const sessionId = action && await callbacks.getOrCreateSession(ref);
      if (action && sessionId) await callbacks[action](sessionId);
    })();
  }, [actions, onClose]);

  return (
    <Dialog fullScreen open={open} onClose={onClose} aria-label="Labs overview">
      <Suspense fallback={null}>
        <LabsOverview
          cards={cards}
          lifecycleAvailable
          showEndpoints={false}
          loadSources={loadSources}
          sourcesRevision={revision}
          watchUsage={watchUsage}
          onOpen={(card) => run(card)}
          onDeploy={(card) => run(card, "deployLab")}
          onDestroy={(card) => run(card, "destroyLab")}
          onCreateLab={() => {
            onClose();
            actions.openNewLabDialog();
          }}
          onClose={onClose}
        />
      </Suspense>
    </Dialog>
  );
}
