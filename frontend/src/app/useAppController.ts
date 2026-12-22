import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useIsLocked, useTopoViewerActions } from "@containerlab/clab-ui";
import {
  createClabUiRuntime,
  type ClabUiRuntime,
  type TopologyUiContext,
  type TopologyUiRequestOptions,
} from "@containerlab/clab-ui/host";
import type { TopologySessionClient } from "@containerlab/clab-ui/session";
import { api, type DeployDiffResult, type DeployPlan } from "../api/client";
import { DEMO_MODE, defaultRuntimeSnackbar, type RuntimeSnackbarState, type WorkspaceEntry } from "../lifecycle/types";
import { matchesTerminalShortcut, quickOpenShortcut } from "./terminalShortcut";
import { inVscode, isFromVscode, openVscodePage } from "../host/vscodeWindow";
import { EXPLORER_ACTION_MESSAGE, forwardExplorerCallbacks, isVscodeExplorerView, runForwardedExplorerAction } from "../host/vscodeExplorerBridge";
import type { ExplorerActionCallbacks } from "../hooks/useExplorerController";

import {
  useAppData,
  useNetlabLinksPalettePortal,
  useDeployLogCopyButton,
  useTabManager,
  useLabLifecycle,
  type ValidationIssue,
  type DeployDecision,
  type LifecycleCompletion,
  type LifecycleModalAction,
  setLifecycleActions,
  useExplorerController,
  type ExplorerIncomingMessage,
  useSessionDock,
  type SessionTab,
  useBrowserNotifications,
  useNetlabLenses,
  useRightPanelTabMemory,
  useAutoOpenComposerTab,
  useSelectPanelTabOnOpen,
  netlabNodeEditorTabs,
  useCustomPaletteTabs,
  useRenderDeployMenuItems,
  openConfigsDialog,
  openMonitoringDialog,
  openToolsDialog,
  registerFileOpener,
  registerAgentsPanelOpener,
  registerWebTabOpener,
  setSketchClient,
  createApiClabUiHost,
  type AppClabUiHost,
  createDemoClabUiHost,
  clearDirCache,
  type DeploymentProgress,
  persistAgentsPanelOpen,
  readAgentsPanelOpen,
  useProposalWatcher,
  useIsPhone,
  type SettingsTab,
  type TopologyRef,
  runningLabMatches,
  useAgentGuide,
  useQuickActions,
  useAssistantService,
  useRuntimePolling,
  useTabRestore,
  fallbackTopologyRef,
  useTransformTracking,
  refreshSnapshotQuietly
} from "./appControllerDeps";
import {
  exportClabTarball, exportDrawioDownload, inspectLabAndSet, installEdgesharkAction, killAllWiresharkVncAction,
  openLabGraphPopup, runFcliPopup, saveLabConfigs, uninstallEdgesharkAction, type InspectOutputState
} from "./labActions";

/** App-wide keyboard shortcuts. Ctrl/Cmd+I stays out of the way while the
 * user is typing so it never fights a text field's own shortcuts. */
function globalShortcut(event: KeyboardEvent): "toggle-terminal" | "new-terminal" | "quick-open" | "assistant" | null {
  if (!(event.ctrlKey || event.metaKey)) return null;
  // The terminal key (Settings → General; the backtick by default) shows or hides the panel, with Shift it opens another terminal.
  if (matchesTerminalShortcut(event)) return event.shiftKey ? "new-terminal" : "toggle-terminal";
  // The quick-open key (Settings → General; P by default).
  if (!event.shiftKey && quickOpenShortcut.matches(event)) return "quick-open";
  const key = event.key.toLowerCase();
  if (key !== "i" || event.altKey) return null;
  const target = event.target as HTMLElement | null;
  const editable = target?.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName ?? "");
  return editable ? null : "assistant";
}

/** Nothing to decide before a deploy — valid, no instance conflict, and either
 * a first deploy or YAML unchanged since the last one — so skip the review. */
function nothingToReview(issues: ValidationIssue[], plan: DeployPlan | null, diff: DeployDiffResult): boolean {
  return issues.length === 0 && !plan?.conflict && !(diff.baselineExists && diff.changed);
}

/** Follow-up buttons for the finished-command modal. */
function lifecycleFollowUps(
  result: LifecycleCompletion,
  run: { deploy: (sid: string, multilabId: number) => void; validate: (sid: string) => void }
): LifecycleModalAction[] {
  const sid = result.sessionId;
  if (!sid || result.action !== "up") return [];
  if (!result.success && result.suggestedMultilabId !== undefined) {
    const id = result.suggestedMultilabId;
    return [{ id: "multilab", label: `Deploy as parallel instance #${id}`, showOn: "error", onClick: () => run.deploy(sid, id) }];
  }
  if (result.success && result.hasValidationTests) {
    return [{ id: "validate", label: "Run netlab validate", showOn: "success", onClick: () => run.validate(sid) }];
  }
  return [];
}

export function useAppController() {
  const isTopologyLocked = useIsLocked();
  const topoViewerActions = useTopoViewerActions();
  // ── Dialog open states ───────────────────────────────────────────────────────
  const [imageManagerOpen, setImageManagerOpen] = useState(false);
  const [runningLabsOpen, setRunningLabsOpen] = useState(false);
  const [labsOverviewOpen, setLabsOverviewOpen] = useState(false);
  const [inspectOutput, setInspectOutput] = useState<InspectOutputState>(null);
  const [cloneOpen, setCloneOpen] = useState(false);
  const [cloneTarget, setCloneTarget] = useState<string | undefined>(undefined);
  const [folderBrowserOpen, setFolderBrowserOpen] = useState(false);
  const [exampleLabsOpen, setExampleLabsOpen] = useState(false);
  const [newFolderParent, setNewFolderParent] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("general");
  const [newLabDialogOpen, setNewLabDialogOpenRaw] = useState(false);
  // "Create a lab with AI" on the empty screen: the new-lab dialog, then the AI agents tab on the fresh lab.
  const newLabForAiRef = useRef(false);
  const [aiNudge, setAiNudge] = useState(0);
  const setNewLabDialogOpen = useCallback((open: boolean) => {
    if (open) newLabForAiRef.current = false;
    setNewLabDialogOpenRaw(open);
  }, []);
  const openNewLabWithAi = useCallback(() => {
    setNewLabDialogOpenRaw(true);
    newLabForAiRef.current = true;
  }, []);
  const [multiserverEnabled, setMultiserverEnabled] = useState(false);
  // Whether the AI agents panel (MCP setup + proposals) is open; toggled from
  // the toolbar and remembered per browser.
  const [assistantOpen, setAssistantOpen] = useState(() => readAgentsPanelOpen());
  const [validationIssues, setValidationIssues] = useState<ValidationIssue[]>([]);
  const [quickOpen, setQuickOpen] = useState(false);
  const [deploymentProgress, setDeploymentProgress] = useState<DeploymentProgress | null>(null);
  const deploymentProgressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [deployDiff, setDeployDiff] = useState<DeployDiffResult | null>(null);
  const [deployValidationIssues, setDeployValidationIssues] = useState<ValidationIssue[]>([]);
  const [deployTargetLab, setDeployTargetLab] = useState<string | null>(null);
  const deployDecisionRef = useRef<((decision: DeployDecision) => void) | null>(null);
  const [deployPlan, setDeployPlan] = useState<DeployPlan | null>(null);

  useEffect(() => {
    persistAgentsPanelOpen(assistantOpen);
  }, [assistantOpen]);

  // ── Explorer (left sidebar) toggle ──────────────────────────────────────────────────────
  const isPhone = useIsPhone();
  const isVscodeEmbed = inVscode();
  const isExplorerView = isVscodeExplorerView();
  const [isLeftSidebarOpen, setIsLeftSidebarOpen] = useState(() => !isVscodeEmbed);
  const handleToggleLeftSidebar = useCallback(() => {
    setIsLeftSidebarOpen(prev => !prev);
  }, []);

  // ── Toast ────────────────────────────────────────────────────────────────────
  const [runtimeSnackbar, setRuntimeSnackbar] = useState<RuntimeSnackbarState>(defaultRuntimeSnackbar);
  const addToast = useCallback((message: string, severity: RuntimeSnackbarState["severity"] = "info") => {
    setRuntimeSnackbar({ open: true, message, severity });
  }, []);
  const addToastRef = useRef(addToast);
  addToastRef.current = addToast;
  const {
    supported: notificationsSupported,
    enabled: notificationsEnabled,
    permission: notificationPermission,
    toggle: toggleNotifications,
    notify: sendSystemNotification,
  } = useBrowserNotifications(addToast);

  // ── Stable refs for cross-hook wiring ────────────────────────────────────────
  const hostRef = useRef<AppClabUiHost | null>(null);
  const runtimeRef = useRef<ClabUiRuntime | null>(null);
  const runtimeSessionRef = useRef<TopologySessionClient | null>(null);
  const refreshCanvasRef = useRef<() => void>(() => { });
  const explorerSubscribers = useRef<Set<(msg: ExplorerIncomingMessage) => void>>(new Set());

  // ── Hooks ────────────────────────────────────────────────────────────────────
  const handlePluginPanelChangedRef = useRef<() => Promise<void>>(() => Promise.resolve());
  // Assigned in the transform-tracking block below, which is declared after
  // useAppData needs it.
  const handleTransformDoneRef = useRef<() => void>(() => { });
  // Assigned once the lenses hook exists, further down.
  const invalidateLensesRef = useRef<() => void>(() => { });

  const {
    startup, checkStartup,
    themeMode, handleThemeChange,
    labFiles, runningLabsStatus,
    workspaces, setWorkspaces,
    fetchFiles, refreshStatus,
    yamlSchema
  } = useAppData({
    hostRef,
    onFilesChanged: useCallback(() => {
      void handlePluginPanelChangedRef.current();
    }, []),
    onTransformDone: useCallback(() => {
      handleTransformDoneRef.current();
    }, []),
  });

  const netlabLinksPaletteContainer = useNetlabLinksPalettePortal();

  // Drop a "Copy" button into clab-ui's vendored deploy-progress modal.
  useDeployLogCopyButton();

  // Stable data refs consumed by the explorer controller (avoids rebuilding controller on every render)
  const labFilesRef = useRef(labFiles); labFilesRef.current = labFiles;
  const runningLabsStatusRef = useRef(runningLabsStatus); runningLabsStatusRef.current = runningLabsStatus;
  const workspacesRef = useRef(workspaces); workspacesRef.current = workspaces;

  // ── Explorer bridge (must be created before host) ────────────────────────────
  // Set once the tab manager exists (below): closes the deleted lab's tab and refreshes the lab lists.
  const labDeletedRef = useRef<(topologyPath: string) => void>(() => undefined);
  const explorerCallbacks: ExplorerActionCallbacks = {
      openLab: (topoRef) => handleOpenLabRef.current(topoRef),
      openFileTab: (input) => handleOpenFileTabRef.current(input),
      getOrCreateSession: (topoRef) => getOrCreateSessionRef.current(topoRef),
      deployLab: (sid) => handleDeployLabRef.current(sid),
      destroyLab: (sid) => handleDestroyLabRef.current(sid),
      netlabInitial: (sid) => handleNetlabInitialRef.current(sid),
      netlabCreateConfigs: (sid) => handleNetlabCreateConfigsRef.current(sid),
      netlabRestart: (sid) => handleNetlabRestartRef.current(sid),
      netlabValidate: (sid) => handleNetlabValidateRef.current(sid),
      netlabCollect: (sid) => handleNetlabCollectRef.current(sid),
      saveLabConfigs: (sid) => saveLabConfigs(sid, addToast),
      openNewLabDialog: () => setNewLabDialogOpen(true),
      openCloneDialog: (target?: string) => { setCloneTarget(target); setCloneOpen(true); },
      openAddWorkspace: () => setFolderBrowserOpen(true),
      openExampleLabs: () => setExampleLabsOpen(true),
      newFolder: (parentPath) => setNewFolderParent(parentPath),
      labDeleted: (topologyPath) => labDeletedRef.current(topologyPath),
      removeWorkspace: async (path) => {
        const r = await api.removeWorkspace(path);
        setWorkspaces(r.workspaces as WorkspaceEntry[]);
        void fetchFiles();
      },
      openImageManager: () => setImageManagerOpen(true),
      openRunningLabs: () => setRunningLabsOpen(true),
      openLabGraph: (sid, layout) => openLabGraphPopup(sid, layout, addToast),
      exportDrawio: (sid, layout) => exportDrawioDownload(sid, layout, addToast),
      inspectLab: (sid) => inspectLabAndSet(sid, setInspectOutput),
      runFcli: (sid, command) => runFcliPopup(sid, command, addToast),
      // Node items from the Running Labs tree carry their lab; open that lab
      // first so the terminal lands in the right session even when a
      // different lab (or none) is on the canvas.
      openShell: async (n, ref) => openShellRef.current(n, ref ? await ensureLabActiveRef.current(ref) : undefined),
      showLogs: async (n, ref) => openLogsRef.current(n, ref ? await ensureLabActiveRef.current(ref) : undefined),
      openDrawioWizard: () => openDrawioWizardRef.current(),
      openMultiExec: async (ref) => openMultiExecRef.current(await ensureLabActiveRef.current(ref)),
      openRunningConfigs: async (ref) => openConfigsDialog(await ensureLabActiveRef.current(ref)),
      exportClabTarball: async (ref) => {
        const sid = await ensureLabActiveRef.current(ref);
        if (sid) await exportClabTarball(sid, addToast);
      },
      openTools: async (ref) => {
        const sid = await ensureLabActiveRef.current(ref);
        if (sid) openToolsDialog({ sessionId: sid, openShell: (name) => openShellRef.current(name, sid) });
      },
      openMonitoring: async (ref) => {
        const sid = await ensureLabActiveRef.current(ref);
        if (sid) openMonitoringDialog({ sessionId: sid });
      },
      nodeLifecycle: async (n, action, ref) => handleNodeLifecycleRef.current(n, action, ref ? await getOrCreateSessionRef.current(ref) : undefined),
      installEdgeshark: () => installEdgesharkAction(addToast),
      uninstallEdgeshark: () => uninstallEdgesharkAction(addToast),
      killAllWiresharkVNC: () => killAllWiresharkVncAction(addToast),
      addToast
  };
  // The canvas runs the actions the VS Code sidebar forwards (see vscodeExplorerBridge).
  const explorerCallbacksRef = useRef(explorerCallbacks); explorerCallbacksRef.current = explorerCallbacks;
  const { explorerBridge, explorerControllerRef } = useExplorerController({
    explorerSubscribers, labFilesRef, runningLabsStatusRef, workspacesRef,
    labFiles, runningLabsStatus, workspaces,
    callbacks: isExplorerView ? forwardExplorerCallbacks(explorerCallbacks) : explorerCallbacks
  });

  const { transformRunning, handleTransformPending, handleTransformDone } = useTransformTracking({ refreshCanvasRef, addToast });
  const handleTransformPendingRef = useRef(handleTransformPending); handleTransformPendingRef.current = handleTransformPending;
  handleTransformDoneRef.current = () => {
    // Unconditional: a completed transform means the transformed topology the
    // lenses analyse has changed, whether or not this canvas was waiting on it.
    // The hook defers the actual refetch until a lens is on screen.
    invalidateLensesRef.current();
    handleTransformDone();
  };

  // ── Host + runtime ───────────────────────────────────────────────────────────
  const host = useMemo(() => {
    const base = DEMO_MODE
      ? createDemoClabUiHost({ explorer: explorerBridge, meta: { isDevMock: true } })
      : createApiClabUiHost({
          explorer: explorerBridge,
          meta: { isDevMock: true },
          onError: (message) => addToastRef.current(message, "error"),
        });
    // Override snapshot fetching *in place* so we keep `base`'s object identity.
    // The host's internal topoViewer dispatchers (onNodeAction)
    // read those callbacks off this exact object, so wrapping it in a new object
    // would silently drop handlers set on `host` later (canvas drops did nothing).
    const origTopology = base.topology;
    base.topology = {
      ...origTopology,
      requestSnapshot: async (ctx: TopologyUiContext, opts?: TopologyUiRequestOptions) => {
        if (!ctx.sessionId) {
          return { revision: 0, nodes: [], edges: [], annotations: {}, yamlFileName: "", annotationsFileName: "", yamlContent: "", annotationsContent: "", labName: "", mode: "view" as const, deploymentState: "unknown" as const, canUndo: false, canRedo: false };
        }
        const snap = await origTopology.requestSnapshot(ctx, opts);
        handleTransformPendingRef.current(snap);
        return snap;
      }
    };
    return base;
  }, [explorerBridge]);
  hostRef.current = host;

  const runtime = useMemo(() => createClabUiRuntime({
    host,
    initialContext: { sessionId: "", mode: "edit", deploymentState: "undeployed" },
    nodeEditorTabs: netlabNodeEditorTabs,
  }), [host]);
  runtimeRef.current = runtime;
  runtimeSessionRef.current = runtime.session;

  const refreshCanvas = useCallback(() => {
    if (runtime?.session) void refreshSnapshotQuietly(runtime.session);
  }, [runtime]);
  refreshCanvasRef.current = refreshCanvas;

  // ── Tab + session management ─────────────────────────────────────────────────
  const {
    sessionId, openTabs, activeTabId, activeFileTab, activeWebTab, handleOpenWebTab,
    activateLabTab, handleOpenLab, handleActivateLabTab, handleCloseLab,
    handleOpenFileTab, handleFileTabChange, handleFileTabSave, handleFileTabReload, refreshOpenFiles,
    handleCreateLab: createLab, getOrCreateSession, topologyPathForSession, restoreTabSession
  } = useTabManager({ host, fetchFiles, addToast, runtimeRef, labFiles });

  const handleCreateLab = useCallback(async (name: string) => {
    const forAi = newLabForAiRef.current;
    newLabForAiRef.current = false;
    await createLab(name);
    if (forAi) {
      setAssistantOpen(true);
      setAiNudge((n) => n + 1);
    }
  }, [createLab]);

  labDeletedRef.current = (topologyPath) => {
    for (const tab of openTabs) {
      if (tab.kind === "topology" && tab.topologyRef?.yamlPath === topologyPath) void handleCloseLab(tab.id);
    }
    clearDirCache(); // the file explorer's cached folder listings still show the deleted lab
    void fetchFiles();
    explorerControllerRef.current?.scheduleSnapshot(0);
    addToast("Lab deleted", "success");
  };

  // A web tab (Grafana) wants the full width: fold clab-ui's side panel away
  // while one is shown, and reopen it on the way back if it was folded here.
  // clab-ui owns the panel's state, so this goes through its own toggle.
  const webTabShown = Boolean(activeWebTab);
  const panelFoldedForWebTabRef = useRef(false);
  useEffect(() => {
    const toggle = document.querySelector<HTMLElement>("[data-testid='panel-toggle-btn']");
    const paper = document.querySelector<HTMLElement>("[data-testid='context-panel'] .MuiDrawer-paper");
    const open = paper ? getComputedStyle(paper).visibility !== "hidden" : false;
    if (webTabShown) {
      if (open && toggle) {
        toggle.click();
        panelFoldedForWebTabRef.current = true;
      }
    } else if (panelFoldedForWebTabRef.current) {
      panelFoldedForWebTabRef.current = false;
      if (!open) toggle?.click();
    }
  }, [webTabShown]);

  // ── Session dock (node shells + log streams) ────────────────────────────────
  const sessionDock = useSessionDock(sessionId);
  const handleSessionPopOut = useCallback((tab: SessionTab) => {
    if (!sessionId) return;
    const page = { popout: tab.kind, node: tab.node, sessionId };
    if (openVscodePage(page, tab.kind === "logs" ? `Logs: ${tab.node}` : tab.node || tab.kind)) {
      sessionDock.closeTab(tab.key);
      return;
    }
    const params = new URLSearchParams(page);
    const url = `${window.location.origin}${window.location.pathname}?${params.toString()}`;
    // Strip the browser chrome (address bar, menu, toolbar) so the pop-out
    // reads as a small app window rather than a second browser tab.
    const win = window.open(url, `netlab-${tab.kind}-${tab.node}`, "width=960,height=640,menubar=no,toolbar=no,location=no,status=no,resizable=yes");
    if (!win) {
      addToast("The browser blocked the pop-out window — allow pop-ups for this site.", "warning");
      return;
    }
    sessionDock.closeTab(tab.key);
  }, [sessionId, sessionDock, addToast]);

  // Owned here (not inside the palette tab) so lens/inspector state survives
  // switching to another dock tab and back.
  // Keyed by the last lab tab so visiting a file/web tab does not refetch lenses.
  const lastLabTabId = useRef<string | undefined>(undefined);
  // On a phone the explorer covers the canvas: get it out of the way when a lab or file opens, and bring it back
  // when the last tab closes (it is then the only thing to look at).
  const hasTabs = openTabs.length > 0;
  useEffect(() => {
    if (!isPhone) return;
    setIsLeftSidebarOpen(!hasTabs);
    if (!hasTabs) return;
    // The canvas laid itself out while the explorer covered it: fit the topology to the whole screen once the
    // explorer has slid away (its transition is 250ms).
    const timer = window.setTimeout(() => hostRef.current?.emitTopoViewerEvent?.({ type: "fitViewport" }), 400);
    return () => window.clearTimeout(timer);
  }, [isPhone, activeTabId, hasTabs]);

  if (openTabs.some((t) => t.id === activeTabId && t.kind === "topology")) lastLabTabId.current = activeTabId ?? undefined;
  const netlabLenses = useNetlabLenses(sessionId ?? "", lastLabTabId.current);
  const { applyDeploymentProgress } = netlabLenses;
  invalidateLensesRef.current = netlabLenses.invalidate;
  useRightPanelTabMemory(sessionId);

  // When the tab open on the canvas is a unit file (lives in a `units/` dir),
  // a "Composer" tab joins clab-ui's native palette (Nodes/Groups/Plugins/…)
  // so composition can be edited in place, in the same drawer instead of a
  // second panel competing with it. Plain labs never trigger it.
  const activeUnitPath = useMemo(() => {
    const tab = openTabs.find((t) => t.id === activeTabId && t.kind === "topology");
    const path = tab?.kind === "topology" ? tab.topologyRef?.yamlPath : undefined;
    return path && /(^|\/)units\/[^/]+\.ya?ml$/i.test(path) ? path : null;
  }, [openTabs, activeTabId]);
  useAutoOpenComposerTab(activeUnitPath);
  useSelectPanelTabOnOpen("AI agents", assistantOpen, aiNudge);

  const labNameForSession = useCallback((sid: string): string | null => {
    const path = topologyPathForSession(sid);
    if (!path) return null;
    return labFilesRef.current.find((file) => file.path === path)?.labName ?? path.split("/").slice(-2, -1)[0] ?? null;
  }, [topologyPathForSession]);

  const handleLifecycleFinished = useCallback((result: LifecycleCompletion) => {
    const activeTab = openTabs.find((tab) => tab.id === activeTabId && tab.kind === "topology");
    // The command may have run for a lab that is not on the canvas (explorer).
    const labName = (result.sessionId ? labNameForSession(result.sessionId) : null)
      ?? (activeTab?.kind === "topology" ? activeTab.topologyRef?.labName : undefined);
    setLifecycleActions(lifecycleFollowUps(result, {
      deploy: (sid, multilabId) => void handleDeployLabRef.current(sid, multilabId),
      validate: (sid) => void handleNetlabValidateRef.current(sid),
    }));
    const subject = labName ? `${result.label} · ${labName}` : result.label;
    if (result.success) {
      addToast(`${subject} completed`, "success");
      sendSystemNotification("netlab job completed", subject, `netlab-job-${result.label}`);
    } else {
      const detail = result.errorMessage || `${result.label} failed`;
      addToast(`${subject} failed: ${detail}`, "error");
      sendSystemNotification("netlab job failed", `${subject}\n${detail}`, `netlab-job-${result.label}`);
    }
  }, [activeTabId, addToast, labNameForSession, openTabs, sendSystemNotification]);

  const requestDeployApproval = useCallback(async (targetSid?: string): Promise<DeployDecision> => {
    // Review the lab that is being deployed — an explorer "Deploy" on another
    // lab must not be reviewed (and badged) against the canvas's lab.
    const sid = targetSid ?? sessionId;
    if (!sid) return { proceed: false };
    const onCanvas = sid === sessionId;
    const targetPath = topologyPathForSession(sid);
    const targetLab = labFilesRef.current.find((file) => file.path === targetPath)?.labName
      ?? (targetPath ? targetPath.split("/").slice(-2, -1)[0] ?? targetPath : null);
    try {
      const [validation, diff, plan] = await Promise.all([
        api.labPreflight(sid),
        api.getDeployDiff(sid),
        // Best effort: without it the review simply omits the conflict hint.
        api.getDeployPlan(sid).catch(() => null)
      ]);
      const issues = validation.issues as ValidationIssue[];
      if (onCanvas) {
        setValidationIssues(issues);
        refreshCanvas();
      }
      if (nothingToReview(issues, plan, diff)) {
        topoViewerActions.setProcessing(true, "deploy");
        return { proceed: true };
      }
      setDeployValidationIssues(issues);
      setDeployTargetLab(targetLab);
      setDeployPlan(plan);
      setDeployDiff(diff);
      // clab-ui opens its lifecycle progress modal before calling the host.
      // Hide that modal while the preflight review is awaiting a decision;
      // otherwise the review dialog sits behind it and deployment appears to
      // hang forever at "Waiting for command output".
      topoViewerActions.closeLifecycleModal();
      const decision = await new Promise<DeployDecision>((resolve) => {
        deployDecisionRef.current = resolve;
      });
      topoViewerActions.setProcessing(decision.proceed, decision.proceed ? "deploy" : undefined);
      return decision;
    } catch (err) {
      addToast(`Could not prepare deploy review: ${err instanceof Error ? err.message : String(err)}`, "error");
      return { proceed: false };
    }
  }, [addToast, refreshCanvas, sessionId, topologyPathForSession, topoViewerActions]);

  const handleDeploymentProgress = useCallback((progress: DeploymentProgress) => {
    if (deploymentProgressTimerRef.current) clearTimeout(deploymentProgressTimerRef.current);
    setDeploymentProgress((current) => {
      const sameRun = Boolean(current && current.startedAt === progress.startedAt && current.action === progress.action);
      return { ...progress, nodes: sameRun && current ? { ...current.nodes, ...progress.nodes } : progress.nodes };
    });
    applyDeploymentProgress(progress);
    if (progress.done) {
      deploymentProgressTimerRef.current = setTimeout(() => setDeploymentProgress(null), 4000);
    }
  }, [applyDeploymentProgress]);

  useEffect(() => {
    if (isVscodeEmbed) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const shortcut = globalShortcut(event);
      if (!shortcut) return;
      event.preventDefault();
      if (shortcut === "toggle-terminal") toggleSessionDockRef.current();
      if (shortcut === "new-terminal") newTerminalRef.current();
      if (shortcut === "quick-open") setQuickOpen(true);
      if (shortcut === "assistant") setAssistantOpen((open) => !open);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isVscodeEmbed]);

  // ── Lab lifecycle commands ───────────────────────────────────────────────────
  const {
    handleDeployLab, handleDestroyLab,
    handleNetlabInitial, handleNetlabCreateConfigs, handleNetlabRestart,
    handleNetlabValidate, handleNetlabCollect
  } = useLabLifecycle({
    host,
    fetchFiles,
    refreshStatus,
    refreshCanvas,
    onValidationIssues: setValidationIssues,
    beforeDeploy: requestDeployApproval,
    onDeploymentProgress: handleDeploymentProgress,
    onLifecycleFinished: handleLifecycleFinished,
    labNameForSession
  });

  const handleRerunDeployment = useCallback((action: string) => {
    if (!sessionId) return;
    if (action === "up") void handleDeployLab(sessionId);
    else if (action === "down") void handleDestroyLab(sessionId);
    else if (action === "initial") void handleNetlabInitial(sessionId);
    else if (action === "create-configs") void handleNetlabCreateConfigs(sessionId);
    else if (action === "restart") void handleNetlabRestart(sessionId);
    else addToast(`Cannot rerun unsupported deployment action: ${action}`, "warning");
  }, [addToast, handleDeployLab, handleDestroyLab, handleNetlabCreateConfigs, handleNetlabInitial, handleNetlabRestart, sessionId]);

  // The active lab is "running" when it matches an instance in the live
  // `netlab status` snapshot (same matcher the explorer tree uses).
  const activeLabRunning = useMemo(() => {
    const activeLab = openTabs.find((tab) => tab.id === activeTabId && tab.kind === "topology");
    if (activeLab?.kind !== "topology") return false;
    const labName = activeLab.topologyRef?.labName;
    const yamlPath = activeLab.topologyRef?.yamlPath;
    return Object.values(runningLabsStatus).some((info) => runningLabMatches(info, yamlPath, labName));
  }, [openTabs, activeTabId, runningLabsStatus]);

  const activeTopologyRef = useMemo(() => {
    const tab = openTabs.find((candidate) => candidate.id === activeTabId && candidate.kind === "topology");
    return tab?.kind === "topology" ? tab.topologyRef : undefined;
  }, [openTabs, activeTabId]);

  useEffect(() => {
    setValidationIssues([]);
    setDeployDiff(null);
    setDeployValidationIssues([]);
    deployDecisionRef.current?.({ proceed: false });
    deployDecisionRef.current = null;
  }, [sessionId]);

  // Per-node container lifecycle: containerlab 0.77+ reconciles links via
  // `clab apply` after a start/restart (the backend runs it when available),
  // so individual node toggles are safe to expose.
  const handleNodeLifecycle = useCallback((nodeName: string, action: "start" | "stop" | "restart" | "pause" | "unpause" | "save", forSession?: string | null) => {
    const sid = forSession ?? sessionId;
    if (!sid) return;
    addToast(`Running ${action} on ${nodeName}…`, "info");
    void api.nodeAction(sid, nodeName, action)
      .then((res) => {
        if (res.code !== 0) addToast(`Node ${nodeName}: ${action} failed — ${res.stderr || res.stdout || `exit ${res.code}`}`, "error");
        // A zero exit with stderr is a success with a caveat (e.g. links not
        // reconciled on containerlab < 0.77) — surface it, don't swallow it.
        else if (res.stderr) addToast(`Node ${nodeName}: ${res.stderr}`, "warning");
        else addToast(`Node ${nodeName}: ${action} finished`, "success");
      })
      .catch((err: unknown) => addToast(`Node ${nodeName}: ${action} failed — ${String(err)}`, "error"))
      .finally(() => { void refreshStatus(); refreshCanvasRef.current(); });
  }, [sessionId, addToast, refreshStatus]);

  // Node shell action wiring
  React.useEffect(() => {
    host.onNodeAction = (action: string, nodeName: string) => {
      if (action === "shell" || action === "ssh") sessionDock.openTab("shell", nodeName);
      if (action === "logs") sessionDock.openTab("logs", nodeName);
      if (action === "start" || action === "stop" || action === "restart" || action === "save") {
        handleNodeLifecycle(nodeName, action);
      }
    };
    host.onLinkResult = (message, severity) => addToast(message, severity);
    return () => { host.onNodeAction = undefined; host.onLinkResult = undefined; };
  }, [host, sessionDock, handleNodeLifecycle, addToast]);

  useEffect(() => {
    host.onBeforeDeploy = requestDeployApproval;
    host.onDeploymentProgress = handleDeploymentProgress;
    host.onLifecycleFinished = handleLifecycleFinished;
    return () => {
      host.onBeforeDeploy = undefined;
      host.onDeploymentProgress = undefined;
      host.onLifecycleFinished = undefined;
    };
  }, [handleDeploymentProgress, handleLifecycleFinished, host, requestDeployApproval]);

  useRuntimePolling({ host, runtime, sessionId, openTabs, activeTabId, activateLabTab });

  // Feed locally available docker images into clab-ui's node-template editor.
  // clab-ui's useDockerImages reads window.__DOCKER_IMAGES__ and listens for
  // the 'docker-images-updated' event; populating both turns the Image/Version
  // fields into autocomplete dropdowns of images that actually exist locally.
  React.useEffect(() => {
    if (DEMO_MODE || startup.status !== "ready") return;
    let cancelled = false;
    api.getImageReferences()
      .then((images) => {
        if (cancelled) return;
        window.__DOCKER_IMAGES__ = images;
        window.dispatchEvent(new CustomEvent("docker-images-updated", { detail: images }));
      })
      .catch(() => { /* dropdowns gracefully fall back to free-text inputs */ });
    return () => { cancelled = true; };
  }, [startup.status]);

  // Stable callback refs for explorer controller (avoids re-creating controller on dependency changes)
  const sessionIdRef = useRef(sessionId); sessionIdRef.current = sessionId;
  const openShell = useCallback((node: string, sid?: string | null) => sessionDock.openTab("shell", node, sid ?? undefined), [sessionDock]);
  const openLogs = useCallback((node: string, sid?: string | null) => sessionDock.openTab("logs", node, sid ?? undefined), [sessionDock]);
  // Make `ref` the canvas's lab (opening it if needed) and return its session.
  const ensureLabActive = useCallback(async (ref: TopologyRef): Promise<string | null> => {
    const sid = await getOrCreateSession(ref);
    if (sid && sid === sessionIdRef.current) return sid;
    await handleOpenLab(ref);
    return getOrCreateSession(ref);
  }, [getOrCreateSession, handleOpenLab]);
  const ensureLabActiveRef = useRef(ensureLabActive); ensureLabActiveRef.current = ensureLabActive;
  const openMultiExec = useCallback((sid?: string | null) => sessionDock.openTab("multi", "nodes", sid ?? undefined), [sessionDock]);
  const openAgentTerminal = useCallback((agentId: string, another?: boolean) => sessionDock.openAgent(agentId, another), [sessionDock]);
  const closeAgentTerminal = useCallback((node: string) => sessionDock.closeAgent(node), [sessionDock]);
  const openMultiExecRef = useRef(openMultiExec); openMultiExecRef.current = openMultiExec;
  // Like VS Code's terminal toggle: show or hide the bottom panel; with nothing open in it yet, start a terminal.
  const toggleSessionDock = useCallback(() => {
    if (sessionDock.tabs.length === 0) sessionDock.openTerminal();
    else sessionDock.setOpen(!sessionDock.open);
  }, [sessionDock]);
  const toggleSessionDockRef = useRef(toggleSessionDock); toggleSessionDockRef.current = toggleSessionDock;
  const newTerminalRef = useRef(sessionDock.openTerminal); newTerminalRef.current = sessionDock.openTerminal;
  const openDrawioWizard = useCallback(() => sessionDock.openTab("drawio", "diagram"), [sessionDock]);
  const openShellRef = useRef(openShell); openShellRef.current = openShell;
  const openLogsRef = useRef(openLogs); openLogsRef.current = openLogs;
  const openDrawioWizardRef = useRef(openDrawioWizard); openDrawioWizardRef.current = openDrawioWizard;
  const handleNodeLifecycleRef = useRef(handleNodeLifecycle); handleNodeLifecycleRef.current = handleNodeLifecycle;
  const handleOpenLabRef = useRef(handleOpenLab); handleOpenLabRef.current = handleOpenLab;
  const handleOpenFileTabRef = useRef(handleOpenFileTab); handleOpenFileTabRef.current = handleOpenFileTab;
  const handleOpenWebTabRef = useRef(handleOpenWebTab); handleOpenWebTabRef.current = handleOpenWebTab;
  useEffect(() => {
    registerWebTabOpener((input) => handleOpenWebTabRef.current(input));
    return () => registerWebTabOpener(null);
  }, []);
  useEffect(() => {
    registerFileOpener((path) => void handleOpenFileTabRef.current({ endpointId: "local", path }));
    return () => registerFileOpener(null);
  }, []);
  useEffect(() => {
    registerAgentsPanelOpener(() => { setAssistantOpen(true); setAiNudge((n) => n + 1); });
    return () => registerAgentsPanelOpener(null);
  }, []);
  // The pen saves its strokes as annotations through clab-ui's own session client.
  useEffect(() => { setSketchClient(runtime.session); }, [runtime.session]);
  const getOrCreateSessionRef = useRef(getOrCreateSession); getOrCreateSessionRef.current = getOrCreateSession;
  const handleDeployLabRef = useRef(handleDeployLab); handleDeployLabRef.current = handleDeployLab;
  const handleDestroyLabRef = useRef(handleDestroyLab); handleDestroyLabRef.current = handleDestroyLab;
  const handleNetlabInitialRef = useRef(handleNetlabInitial); handleNetlabInitialRef.current = handleNetlabInitial;
  const handleNetlabCreateConfigsRef = useRef(handleNetlabCreateConfigs); handleNetlabCreateConfigsRef.current = handleNetlabCreateConfigs;
  const handleNetlabRestartRef = useRef(handleNetlabRestart); handleNetlabRestartRef.current = handleNetlabRestart;
  const handleNetlabValidateRef = useRef(handleNetlabValidate); handleNetlabValidateRef.current = handleNetlabValidate;
  const handleNetlabCollectRef = useRef(handleNetlabCollect); handleNetlabCollectRef.current = handleNetlabCollect;

  useTabRestore({ ready: startup.status === "ready", isExplorerView, labFiles, restoreTabSession });

  // Explorer actions from the VS Code sidebar, which shows only the explorer.
  React.useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!isFromVscode(event)) return;
      if ((event.data as { type?: unknown } | null)?.type !== EXPLORER_ACTION_MESSAGE) return;
      void runForwardedExplorerAction(explorerCallbacksRef.current, event.data);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  React.useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!isFromVscode(event)) return;
      const data = event.data as { type?: string; yamlPath?: unknown; dialog?: unknown } | null;
      if (data?.type === "netlab-ui.openDialog") {
        if (data.dialog === "newLab") setNewLabDialogOpen(true);
        else if (data.dialog === "cloneRepo") { setCloneTarget(undefined); setCloneOpen(true); }
        else if (data.dialog === "imageManager") setImageManagerOpen(true);
        else if (data.dialog === "labsOverview") setLabsOverviewOpen(true);
        else if (data.dialog === "runningLabs") setRunningLabsOpen(true);
        else if (data.dialog === "settings") { setSettingsTab("general"); setSettingsOpen(true); }
        return;
      }
      if (data?.type !== "netlab-ui.openLab" || typeof data.yamlPath !== "string" || !data.yamlPath) return;
      const match = labFiles.find((f) => f?.topologyRef?.yamlPath === data.yamlPath);
      void handleOpenLabRef.current(match?.topologyRef ?? fallbackTopologyRef(data.yamlPath));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [labFiles]);

  // ── Palette tabs ─────────────────────────────────────────────────────────────
  const refreshMultiserverEnabled = useCallback(async () => {
    if (DEMO_MODE || !sessionId) {
      setMultiserverEnabled(false);
      return;
    }
    try {
      const multiserver = await api.getMultiserver(sessionId);
      setMultiserverEnabled(multiserver.enabled);
    } catch {
      setMultiserverEnabled(false);
    }
  }, [sessionId]);

  useEffect(() => {
    void refreshMultiserverEnabled();
  }, [refreshMultiserverEnabled]);

  const { assistantCapabilities, assistantStatus, retryAssistant } = useAssistantService(sessionId);

  const quickActions = useQuickActions({
    host, runtime, sessionId, isTopologyLocked, activeLabRunning, activeTopologyRef, assistantOpen,
    netlabLenses, sessionDock, addToast,
    setAssistantOpen, setNewLabDialogOpen, setRunningLabsOpen, setImageManagerOpen, setLabsOverviewOpen,
    handleOpenLab, handleNetlabValidate, handleNetlabCreateConfigs,
    newTerminalRef, toggleSessionDockRef, openShellRef,
  });

  // Let an attached agent show the user around (MCP ui_* tools)
  useAgentGuide(Boolean(assistantCapabilities), sessionId, quickActions, (node, ifname) => host.openCapture(node, ifname));

  const handlePluginPanelChanged = useCallback(async () => {
    // One snapshot request (it used to fetch it twice: here and again through refreshCanvas).
    if (runtime?.session) await refreshSnapshotQuietly(runtime.session);
    await refreshMultiserverEnabled();
    await refreshOpenFiles();
  }, [runtime, refreshMultiserverEnabled, refreshOpenFiles]);
  handlePluginPanelChangedRef.current = handlePluginPanelChanged;

  useEffect(() => {
    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel("netlab_ui_events");
      bc.onmessage = (event) => {
        if (event.data?.type === "topology_changed" || event.data?.type === "file_changed") {
          void handlePluginPanelChangedRef.current();
        }
      };
    } catch { /* BroadcastChannel fallback */ }

    const onWindowMessage = (event: MessageEvent) => {
      if (event.data?.type === "netlab_topology_changed" || event.data?.type === "netlab_file_changed") {
        void handlePluginPanelChangedRef.current();
      }
    };
    window.addEventListener("message", onWindowMessage);
    return () => {
      bc?.close();
      window.removeEventListener("message", onWindowMessage);
    };
  }, []);

  // Proposals are watched here, not in the AI agents tab, so one that arrives while that tab is hidden still
  // shows up (as a toast and a count on the tab) instead of waiting until the tab is opened again.
  useProposalWatcher(sessionId, Boolean(assistantCapabilities?.enabled), () => {
    addToast("An agent proposed a change. Review it in the AI agents tab (Ctrl+I).", "info");
  });

  const customPaletteTabs = useCustomPaletteTabs({
    sessionId,
    activeUnitPath,
    activeTabId,
    activeLabRunning,
    multiserverEnabled,
    assistantCapabilities,
    assistantOpen,
    handlePluginPanelChanged,
    refreshCanvas,
    netlabLenses,
    validationIssues,
    addToast,
    handleRerunDeployment,
    openAgentTerminal,
    closeAgentTerminal,
  });

  // null until the lens bundle loads; then reflects whether the topology
  // defines any `validate:` tests.
  const hasValidateTests = netlabLenses.bundle ? netlabLenses.bundle.validation.available : null;

  const renderDeployMenuItems = useRenderDeployMenuItems({
    sessionId,
    activeLabRunning,
    hasValidateTests,
    handleNetlabInitial,
    handleNetlabCreateConfigs,
    handleNetlabRestart,
    handleNetlabValidate,
    handleNetlabCollect,
  });

  // Layer dynamic values onto the session-stable runtime.
  // yamlSchema loads async — keeping it out of the runtime useMemo prevents the
  // TopologySessionClient from being recreated when the schema arrives.
  // Palette labels/render hooks are passed via the runtime so clab-ui needs no extra props.
  const appRuntime = useMemo<ClabUiRuntime>(
    () => ({
      ...runtime,
      customPaletteTabs,
      yamlSchema,
      paletteTabLabels: { json: "Annotation JSON" },
      renderDeployMenuItems
    }),
    [runtime, customPaletteTabs, yamlSchema, renderDeployMenuItems]
  );

  return {
    runtime, appRuntime, host,
    sessionId, openTabs, activeTabId, activeFileTab, activeWebTab,
    handleOpenLab, handleActivateLabTab, handleCloseLab,
    handleFileTabChange, handleFileTabSave, handleFileTabReload,
    handleCreateLab, openNewLabWithAi, getOrCreateSession,
    netlabLinksPaletteContainer,
    isLeftSidebarOpen, handleToggleLeftSidebar, isPhone, isVscodeEmbed, isExplorerView,
    themeMode, handleThemeChange,
    labFiles, workspaces, setWorkspaces, fetchFiles,
    startup, checkStartup,
    transformRunning,
    refreshCanvas, addToast,
    validationIssues, setValidationIssues,
    deploymentProgress,
    netlabLenses, sessionDock, openShell, handleSessionPopOut,
    settingsOpen, setSettingsOpen, settingsTab, setSettingsTab,
    notificationsSupported, notificationsEnabled, notificationPermission, toggleNotifications,
    assistantCapabilities, assistantOpen, setAssistantOpen, assistantStatus, retryAssistant,
    deployDiff, deployValidationIssues, deployTargetLab, deployPlan, setDeployDiff, setDeployValidationIssues, deployDecisionRef,
    quickOpen, setQuickOpen,
    isTopologyLocked, quickActions,
    imageManagerOpen, setImageManagerOpen,
    inspectOutput, setInspectOutput,
    labsOverviewOpen, setLabsOverviewOpen, explorerCallbacks, runningLabsStatus,
    runningLabsOpen, setRunningLabsOpen, refreshStatus, handleDestroyLab,
    cloneOpen, cloneTarget, setCloneOpen, setCloneTarget,
    folderBrowserOpen, setFolderBrowserOpen,
    exampleLabsOpen, setExampleLabsOpen,
    newFolderParent, setNewFolderParent,
    newLabDialogOpen, setNewLabDialogOpen,
    runtimeSnackbar, setRuntimeSnackbar,
  };
}
