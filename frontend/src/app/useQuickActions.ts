import { useMemo, type RefObject } from "react";
import { useNodes, useTopoViewerActions, useTopoViewerStore } from "@containerlab/clab-ui";
import type { ClabUiRuntime } from "@containerlab/clab-ui/host";
import { executeTopologyCommand } from "@containerlab/clab-ui/session";
import { api } from "../api/client";
import { openConfigsDialog } from "../host/configsDialogStore";
import { requestCopyLab } from "../host/copyLabStore";
import type { AppClabUiHost } from "../host/createHost";
import { showEmbedDialog } from "../host/embedStore";
import { openLabFile } from "../host/fileOpenStore";
import { guidePath } from "../guide/labGuideHost";
import { openMonitoringDialog } from "../host/monitoringDialogStore";
import { openToolsDialog } from "../host/toolsDialogStore";
import type { useLabLifecycle } from "../hooks/useLabLifecycle";
import type { useNetlabLenses } from "../hooks/useNetlabLenses";
import { openPanelTab } from "../hooks/useRightPanelTabMemory";
import type { useSessionDock } from "../hooks/useSessionDock";
import type { TopologyRef, useTabManager } from "../hooks/useTabManager";
import { exportClabTarball, type Toast } from "./labActions";
import { terminalShortcutLabel, useTerminalShortcut } from "./terminalShortcut";

type SetOpen = (open: boolean) => void;

interface QuickActionInputs extends
  Pick<ReturnType<typeof useTabManager>, "sessionId" | "handleOpenLab">,
  Pick<ReturnType<typeof useLabLifecycle>, "handleNetlabValidate" | "handleNetlabCreateConfigs"> {
  host: AppClabUiHost;
  runtime: ClabUiRuntime;
  isTopologyLocked: boolean;
  activeLabRunning: boolean;
  activeTopologyRef: TopologyRef | undefined;
  assistantOpen: boolean;
  netlabLenses: ReturnType<typeof useNetlabLenses>;
  sessionDock: ReturnType<typeof useSessionDock>;
  addToast: Toast;
  setAssistantOpen: (update: (open: boolean) => boolean) => void;
  setNewLabDialogOpen: SetOpen;
  setRunningLabsOpen: SetOpen;
  setImageManagerOpen: SetOpen;
  setLabsOverviewOpen: SetOpen;
  newTerminalRef: RefObject<() => void>;
  toggleSessionDockRef: RefObject<() => void>;
  openShellRef: RefObject<(node: string, sid?: string | null) => void>;
}

/** The commands of the quick-open palette (also what an AI agent can point the user to). */
export function useQuickActions({
  host, runtime, sessionId, isTopologyLocked, activeLabRunning, activeTopologyRef, assistantOpen,
  netlabLenses, sessionDock, addToast,
  setAssistantOpen, setNewLabDialogOpen, setRunningLabsOpen, setImageManagerOpen, setLabsOverviewOpen,
  handleOpenLab, handleNetlabValidate, handleNetlabCreateConfigs,
  newTerminalRef, toggleSessionDockRef, openShellRef,
}: QuickActionInputs) {
  const canvasNodes = useNodes();
  const topoViewerActions = useTopoViewerActions();
  const terminalShortcut = useTerminalShortcut();
  const hasGuide = useTopoViewerStore((state) => state.guide !== null);
  return useMemo(() => [
    { id: "action:toggle-assistant", guide: true, label: assistantOpen ? "Hide AI agents panel" : "Connect an AI agent (MCP)", detail: "Setup for Claude Code, Codex, Copilot, Cursor, Kiro · proposed changes · Ctrl+I", run: () => setAssistantOpen((open) => !open) },
    { id: "action:new-lab", guide: true, label: "Create a new lab", detail: "Start a topology in the current workspace", run: () => setNewLabDialogOpen(true) },
    { id: "action:running-labs", guide: true, label: "Running netlab labs", detail: "Every lab netlab knows about on this host: shut down, force cleanup", run: () => setRunningLabsOpen(true) },
    { id: "action:image-manager", guide: true, label: "Manage container images", detail: "Open the image manager", run: () => setImageManagerOpen(true) },
    { id: "action:fit", guide: true, label: "Fit topology to canvas", detail: "Center and zoom to all nodes", run: () => host.emitTopoViewerEvent?.({ type: "fitViewport" }) },
    { id: "action:group", label: "Group selected canvas nodes", detail: "Same as Ctrl+G", run: () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "g", code: "KeyG", ctrlKey: true, bubbles: true })) },
    ...(sessionId && !isTopologyLocked ? [{
      id: "action:add-node",
      label: "Add a node",
      detail: "Create a new node at the canvas origin",
      run: () => {
        const used = new Set(canvasNodes.map((node) => node.id));
        let index = 1;
        while (used.has(`node${index}`)) index += 1;
        const id = `node${index}`;
        void executeTopologyCommand({ command: "addNode", payload: { id, name: id, position: { x: 0, y: 0 } } }, undefined, runtime.session)
          .then(() => {
            host.emitTopoViewerEvent?.({ type: "fitViewport" });
            topoViewerActions.selectNode(id);
            topoViewerActions.editNode(id);
          });
      }
    }] : []),
    { id: "action:labs-overview", guide: true, priority: 10, label: "Labs overview", detail: "Every lab as a card: its topology, state, CPU and memory", run: () => setLabsOverviewOpen(true) },
    { id: "action:new-terminal", priority: 10, label: "New terminal", detail: `A normal shell in the lab's folder, in the bottom panel · ${terminalShortcutLabel(terminalShortcut, true)}`, run: () => newTerminalRef.current() },
    { id: "action:toggle-terminal", guide: true, priority: 10, label: "Show or hide the terminal panel", detail: `The bottom panel with shells, logs and your AI agent · ${terminalShortcutLabel(terminalShortcut)}`, run: () => toggleSessionDockRef.current() },
    ...(sessionId && activeLabRunning ? [
      { id: "action:run-on-nodes", guide: true, priority: 10, label: "Run a command on nodes", detail: "Same command on many nodes, one answer per node", run: () => sessionDock.openTab("multi", "nodes") },
      { id: "action:traffic", guide: true, priority: 10, label: "Show live traffic", detail: "Traffic lens: load, drops and down links on every link", run: () => { openPanelTab("Lenses"); netlabLenses.setLens("traffic"); } },
      { id: "action:running-configs", guide: true, priority: 10, label: "Running configs & changes", detail: "What changed on the devices since the last snapshot", run: () => openConfigsDialog(sessionId) },
      { id: "action:clab-tarball", label: "Export as containerlab tarball", detail: "clab.yml + the devices' current configs (netlab clab tarball)", run: () => void exportClabTarball(sessionId, addToast) },
      { id: "action:config-snapshot", label: "Take a config snapshot", detail: "Save every node's running config now", run: () => void api.takeConfigSnapshot(sessionId).then((snap) => addToast(`Snapshot of ${snap.nodes?.length ?? 0} nodes saved`, "success"), (err: unknown) => addToast(`Snapshot failed: ${String(err)}`, "error")) },
    ] : []),
    ...(sessionId ? [
      { id: "action:reports", guide: true, label: "Reports…", detail: "netlab reports: addressing, BGP, OSPF, wiring — as tables, HTML or text", run: () => { openPanelTab("Lenses"); netlabLenses.setReportOpen(true); } },
      { id: "action:monitoring", guide: true, label: "Monitoring…", detail: "Lab health vs topology, metrics and Grafana dashboards (netlab monitoring plugin)", run: () => openMonitoringDialog({ sessionId }) },
      { id: "action:tools", guide: true, label: "External tools…", detail: "Graphite, SuzieQ, NUTS, NSO, Edgeshark next to the lab", run: () => openToolsDialog({ sessionId, openShell: (name) => openShellRef.current(name, sessionId) }) },
      { id: "action:validate", label: "Validate topology", detail: "Run netlab validate", run: () => void handleNetlabValidate(sessionId) },
      { id: "action:create-config", label: "Generate netlab configuration", detail: "Run netlab create", run: () => void handleNetlabCreateConfigs(sessionId) },
      { id: "action:module-filter", label: "Filter canvas by module…", detail: "Spotlight the nodes running OSPF, BGP, VLANs…", nextQuery: "module:", run: () => undefined },
      { id: "action:tour", guide: true, label: "Guided tour & exercises", detail: "Open the tour editor in the Lenses panel", run: () => { openPanelTab("Lenses"); netlabLenses.setTeachingOpen(true); } },
      { id: "action:lab-guide", guide: true, label: "Lab guide", detail: hasGuide ? "The step-by-step guide of this lab" : "Write a step-by-step guide with runnable commands and checks", run: () => openPanelTab("Guide") },
      { id: "action:embed", guide: true, label: "Embed in a web page…", detail: "An interactive diagram of this lab for docs and blogs", run: () => showEmbedDialog(true) },
      ...(activeTopologyRef && hasGuide ? [{ id: "action:edit-guide", label: "Edit the lab guide", detail: "Open its Markdown file", run: () => void openLabFile(guidePath(activeTopologyRef.yamlPath) ?? "") }] : []),
      ...(activeTopologyRef ? [{
        id: "action:copy-lab",
        guide: true,
        label: "Copy this lab to a workspace…",
        detail: "Fork, publish to the shared folder, or duplicate",
        run: () => requestCopyLab({ topologyPath: activeTopologyRef.yamlPath, labName: activeTopologyRef.labName, onCopied: (ref) => void handleOpenLab(ref as TopologyRef) }),
      }] : []),
    ] : [])
  ], [activeLabRunning, activeTopologyRef, addToast, assistantOpen, canvasNodes, handleNetlabCreateConfigs, handleNetlabValidate, handleOpenLab, hasGuide, host, isTopologyLocked, netlabLenses, runtime.session, sessionDock, sessionId, topoViewerActions]);
}
