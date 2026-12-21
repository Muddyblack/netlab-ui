import { createPortal } from "react-dom";
import { Box, GlobalStyles } from "@mui/material";
import "@fontsource/roboto/300.css";
import "@fontsource/roboto/400.css";
import "@fontsource/roboto/500.css";
import "@fontsource/roboto/700.css";
import "@containerlab/clab-ui/styles/global.css";
import "highlight.js/styles/github-dark.css";

import type { OpenTab, OpenWebTab } from "./lifecycle/types";
import { LabHints } from "./components/LabHints";
import { AppTheme } from "./AppTheme";
import { StartupGate } from "./components/StartupGate";
import { AppToolbarActions } from "./app/AppToolbarActions";
import { isVscodeWebview } from "./theme";
import { AppCanvasArea } from "./components/app/AppCanvasArea";
import { AppHeader } from "./components/app/AppHeader";
import { ExplorerSidebar } from "./components/app/ExplorerSidebar";
import { VscodeExplorerView, useAnnounceExplorerView } from "./components/app/VscodeExplorerView";
import { documentContent } from "./components/app/AppDocumentContent";
import { LabTabsBar } from "./components/LabTabsBar";
import { AttractorEmptyState } from "./components/AttractorEmptyState";
import { TransformIndicator } from "./components/TransformIndicator";
import { AppSidebarPortals } from "./components/app/AppSidebarPortals";
import { AppCanvasOverlays } from "./components/app/AppCanvasOverlays";
import { AppDialogs } from "./components/app/AppDialogs";
import { LabsOverviewDialog } from "./components/dialogs/LabsOverviewDialog";
import { AppSecondaryDialogs } from "./components/app/AppSecondaryDialogs";
import { useAppController } from "./app/useAppController";

/**
 * Phone-sized screens (below MUI's `sm`). Most dialogs and tab rows here and in clab-ui are sized for a desktop, so
 * instead of patching each one: dialogs use nearly the whole screen, and a row of tabs that does not fit scrolls
 * sideways rather than being cut off. Only generic MUI classes: clab-ui's own layout is composed through its slots.
 */
const PHONE_STYLES = {
  "@media (max-width: 599.95px)": {
    ".MuiDialog-paper:not(.MuiDialog-paperFullScreen)": {
      margin: "8px !important",
      width: "calc(100% - 16px) !important",
      maxWidth: "none !important",
      maxHeight: "calc(100% - 16px) !important"
    },
    ".MuiTabs-scroller": { overflowX: "auto !important", scrollbarWidth: "none" },
    ".MuiTabs-scroller::-webkit-scrollbar": { display: "none" }
  }
} as const;

/**
 * Touch screens have no hover, and clab-ui's explorer shows a row's "⋮" menu and a section's buttons (add folder,
 * example labs) only on hover: on a phone or tablet they could not be reached at all. Show them, finger-sized.
 */
const TOUCH_STYLES = {
  "@media (hover: none)": {
    ".explorer-node-actions-trigger, .explorer-section-hover-actions": {
      opacity: "1 !important",
      pointerEvents: "auto !important"
    },
    ".explorer-node-actions-trigger": { width: "28px !important", height: "28px !important" }
  }
} as const;

function tabPath(tab: OpenTab): string | undefined {
  if (tab.kind === "topology") return tab.topologyRef?.yamlPath;
  return tab.kind === "file" ? tab.path : tab.url;
}

export default function App() {
  const c = useAppController();
  useAnnounceExplorerView(c.isExplorerView);

  const toolbarActions = (
    <AppToolbarActions
      notificationsSupported={!isVscodeWebview() && c.notificationsSupported}
      notificationsEnabled={c.notificationsEnabled}
      notificationPermission={c.notificationPermission}
      onToggleNotifications={() => void c.toggleNotifications()}
      onToggleTheme={() => c.handleThemeChange(c.themeMode === "dark" ? "light" : "dark")}
      onOpenSettings={() => {
        c.setSettingsTab("general");
        c.setSettingsOpen(true);
      }}
      onQuickOpen={() => c.setQuickOpen(true)}
      onLabsOverview={() => c.setLabsOverviewOpen(true)}
      assistantOpen={c.assistantOpen}
      assistantStatus={c.assistantStatus}
      hasLab={Boolean(c.sessionId)}
      onToggleAssistant={() => {
        if (c.assistantStatus === "connecting") c.retryAssistant(); // do not wait for the next scheduled try
        c.setAssistantOpen((open) => !open);
      }}
      themeMode={c.themeMode}
      hideThemeToggle={isVscodeWebview()}
      compact={c.isPhone}
    />
  );

  // The shell, composed through clab-ui's layout slots: explorer on the left, one header row (explorer toggle,
  // document tabs, global actions), the active file/web tab in place of the canvas, and the start page when nothing
  // is open.
  const header = c.isVscodeEmbed ? (
    <Box
      sx={{
        position: "fixed",
        top: 8,
        right: 8,
        zIndex: 1100,
        display: "flex",
        alignItems: "center",
        gap: "2px",
        p: 0.5,
        borderRadius: "9px",
        bgcolor: "var(--clab-ui-editor-background, var(--vscode-editor-background, #000))",
        backgroundImage: "none",
        border: 1,
        borderColor: "divider",
        boxShadow: "0 2px 8px var(--vscode-widget-shadow, rgba(0, 0, 0, 0.36))"
      }}
    >
      {toolbarActions}
    </Box>
  ) : (
    <AppHeader
      explorerOpen={c.isLeftSidebarOpen}
      onToggleExplorer={c.handleToggleLeftSidebar}
      hideExplorerToggle={false}
      tabs={
        <LabTabsBar
          activeTabId={c.activeTabId}
          tabs={c.openTabs.map((t) => ({ id: t.id, title: t.title, subtitle: t.subtitle, path: tabPath(t), dirty: t.kind === "file" ? t.content !== t.originalContent : false, externalUrl: t.kind === "web" ? t.url : undefined }))}
          onActivate={(id) => void c.handleActivateLabTab(id)}
          onClose={(id) => void c.handleCloseLab(id)}
        />
      }
      actions={toolbarActions}
    />
  );
  const slots = {
    sidebar: c.isVscodeEmbed ? <></> : <ExplorerSidebar open={c.isLeftSidebarOpen} isPhone={c.isPhone} onClose={c.handleToggleLeftSidebar} />,
    header,
    content: documentContent({
      activeFileTab: c.activeFileTab,
      activeWebTab: c.activeWebTab,
      themeMode: c.themeMode,
      onChange: c.handleFileTabChange,
      onClose: (id) => void c.handleCloseLab(id),
      onSave: (id) => void c.handleFileTabSave(id),
      onReload: c.handleFileTabReload
    }),
    emptyState: !c.sessionId && !c.activeFileTab && !c.activeWebTab ? (
      <AttractorEmptyState
        labs={c.labFiles}
        onOpenLab={(topologyRef) => void c.handleOpenLab(topologyRef)}
        onCreateWithAi={c.assistantStatus === "ready" ? c.openNewLabWithAi : undefined}
      />
    ) : undefined
  };

  if (c.isExplorerView) {
    return (
      <AppTheme>
        {c.startup.status !== "ready" ? (
          <StartupGate startup={c.startup} onRetry={c.checkStartup} />
        ) : (
          <VscodeExplorerView runtime={c.appRuntime} />
        )}
      </AppTheme>
    );
  }

  return (
    <AppTheme>
      <GlobalStyles styles={PHONE_STYLES} />
      <GlobalStyles styles={TOUCH_STYLES} />
      {c.startup.status !== "ready" ? (
        <StartupGate startup={c.startup} onRetry={c.checkStartup} />
      ) : (
        <Box
          sx={{
            display: "flex",
            height: "100vh",
            width: "100vw",
            bgcolor: "background.default",
            color: "text.primary",
            overflow: "hidden",
            position: "relative",
          }}
        >
          <AppCanvasArea
            runtime={c.runtime}
            appRuntime={c.appRuntime}
            sessionId={c.sessionId}
            slots={slots}
            overlays={(container) => (
              <>
                {c.sessionId && container && createPortal(<TransformIndicator active={c.transformRunning} />, container)}
                <AppCanvasOverlays
                  portalContainer={container}
                  activeFileTab={c.activeFileTab}
                  activeWebTab={c.activeWebTab}
                  webTabs={c.openTabs.filter((t): t is OpenWebTab => t.kind === "web")}
                  themeMode={c.themeMode}
                  sessionId={c.sessionId}
                  validationIssues={c.validationIssues}
                  setValidationIssues={c.setValidationIssues}
                  deploymentProgress={c.deploymentProgress}
                  activeTabId={c.activeTabId}
                  refreshCanvas={c.refreshCanvas}
                  addToast={c.addToast}
                  handleOpenLab={c.handleOpenLab}
                  netlabLenses={c.netlabLenses}
                  sessionDock={c.sessionDock}
                  openShell={c.openShell}
                  handleSessionPopOut={c.handleSessionPopOut}
                />
              </>
            )}
          />

          <AppSidebarPortals
            sessionId={c.sessionId}
            netlabLinksPaletteContainer={c.netlabLinksPaletteContainer}
            refreshCanvas={c.refreshCanvas}
            addToast={c.addToast}
          />

          <LabHints
            sessionId={c.sessionId}
            openTabs={c.openTabs}
            activeTabId={c.activeTabId}
            workspaces={c.workspaces}
            setWorkspaces={c.setWorkspaces}
            isLocked={c.isTopologyLocked}
            openLab={c.handleOpenLab as (ref: never) => unknown}
            toast={c.addToast}
          />

          <AppDialogs
            settingsOpen={c.settingsOpen}
            setSettingsOpen={c.setSettingsOpen}
            settingsTab={c.settingsTab}
            setSettingsTab={c.setSettingsTab}
            themeMode={c.themeMode}
            notificationsSupported={!isVscodeWebview() && c.notificationsSupported}
            notificationsEnabled={c.notificationsEnabled}
            notificationPermission={c.notificationPermission}
            toggleNotifications={c.toggleNotifications}
            workspaces={c.workspaces}
            setWorkspaces={c.setWorkspaces}
            fetchFiles={c.fetchFiles}
            checkStartup={c.checkStartup}
            startup={c.startup}
            deployDiff={c.deployDiff}
            deployValidationIssues={c.deployValidationIssues}
            deployTargetLab={c.deployTargetLab}
            setDeployDiff={c.setDeployDiff}
            setDeployValidationIssues={c.setDeployValidationIssues}
            deployDecisionRef={c.deployDecisionRef}
            deployPlan={c.deployPlan}
            quickOpen={c.quickOpen}
            setQuickOpen={c.setQuickOpen}
            sessionId={c.sessionId}
            isTopologyLocked={c.isTopologyLocked}
            labFiles={c.labFiles}
            quickActions={c.quickActions}
            handleOpenLab={c.handleOpenLab}
            addToast={c.addToast}
            host={c.host}
            refreshCanvas={c.refreshCanvas}
            imageManagerOpen={c.imageManagerOpen}
            setImageManagerOpen={c.setImageManagerOpen}
            runtime={c.runtime}
            inspectOutput={c.inspectOutput}
            setInspectOutput={c.setInspectOutput}
          />

          <LabsOverviewDialog
            open={c.labsOverviewOpen}
            onClose={() => c.setLabsOverviewOpen(false)}
            labFiles={c.labFiles}
            running={c.runningLabsStatus}
            actions={c.explorerCallbacks}
          />

          <AppSecondaryDialogs
            runningLabsOpen={c.runningLabsOpen}
            setRunningLabsOpen={c.setRunningLabsOpen}
            refreshStatus={c.refreshStatus}
            fetchFiles={c.fetchFiles}
            addToast={c.addToast}
            getOrCreateSession={c.getOrCreateSession}
            handleDestroyLab={c.handleDestroyLab}
            setWorkspaces={c.setWorkspaces}
            cloneOpen={c.cloneOpen}
            cloneTarget={c.cloneTarget}
            setCloneOpen={c.setCloneOpen}
            setCloneTarget={c.setCloneTarget}
            folderBrowserOpen={c.folderBrowserOpen}
            setFolderBrowserOpen={c.setFolderBrowserOpen}
            exampleLabsOpen={c.exampleLabsOpen}
            setExampleLabsOpen={c.setExampleLabsOpen}
            newFolderParent={c.newFolderParent}
            setNewFolderParent={c.setNewFolderParent}
            newLabDialogOpen={c.newLabDialogOpen}
            setNewLabDialogOpen={c.setNewLabDialogOpen}
            handleCreateLab={c.handleCreateLab}
            startup={c.startup}
            runtimeSnackbar={c.runtimeSnackbar}
            setRuntimeSnackbar={c.setRuntimeSnackbar}
            openEnvironmentSettings={() => { c.setSettingsTab("environment"); c.setSettingsOpen(true); }}
          />
        </Box>
      )}
    </AppTheme>
  );
}
