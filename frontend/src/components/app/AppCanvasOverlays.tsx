import { Suspense, lazy } from "react";
import { createPortal } from "react-dom";
import { Box } from "@mui/material";
import { SESSION_DOCK_LAYER_Z } from "./layers";
import { DEMO_MODE, type OpenFileTab, type OpenWebTab, type RuntimeSnackbarState } from "../../lifecycle/types";
import type { TopologyRef } from "../../hooks/useTabManager";
import type { ValidationIssue } from "../../hooks/useLabLifecycle";
import type { SessionTab, useSessionDock } from "../../hooks/useSessionDock";
import type { NetlabLensesState } from "../../hooks/useNetlabLenses";
import type { AppThemeMode } from "../../theme";
import { CanvasValidationSummary } from "../CanvasValidationSummary";
import { CanvasDeploymentProgress, type DeploymentProgress } from "../CanvasDeploymentProgress";
import { UnitsDock } from "../../panels/UnitsDock";
import { NetlabLenses } from "../lenses/NetlabLenses";
import type { UnitInfo } from "../../panels/units-dock/types";
import { LabToolDialogs } from "../dialogs/LabToolDialogs";
import { CanvasLabOverlays } from "./CanvasLabOverlays";

const WebTabPanel = lazy(() => import("../WebTabPanel").then((m) => ({ default: m.WebTabPanel })));
const SessionDock = lazy(() => import("../../terminal/SessionDock").then((m) => ({ default: m.SessionDock })));

interface AppCanvasOverlaysProps {
  /** clab-ui's editor region (see useCanvasOverlayContainer). */
  portalContainer: HTMLElement | null;
  activeFileTab: OpenFileTab | null;
  activeWebTab: OpenWebTab | null;
  webTabs: OpenWebTab[];
  themeMode: AppThemeMode;
  sessionId: string | null;
  validationIssues: ValidationIssue[];
  setValidationIssues: (issues: ValidationIssue[]) => void;
  deploymentProgress: DeploymentProgress | null;
  activeTabId: string | null;
  refreshCanvas: () => void;
  addToast: (message: string, severity?: RuntimeSnackbarState["severity"]) => void;
  handleOpenLab: (topoRef: TopologyRef, opts?: { fitView?: boolean }) => Promise<void>;
  netlabLenses: NetlabLensesState;
  sessionDock: ReturnType<typeof useSessionDock>;
  openShell: (node: string) => void;
  handleSessionPopOut: (tab: SessionTab) => void;
}

export function AppCanvasOverlays({
  portalContainer,
  activeFileTab,
  activeWebTab,
  webTabs,
  themeMode,
  sessionId,
  validationIssues,
  setValidationIssues,
  deploymentProgress,
  activeTabId,
  refreshCanvas,
  addToast,
  handleOpenLab,
  netlabLenses,
  sessionDock,
  openShell,
  handleSessionPopOut
}: AppCanvasOverlaysProps) {
  return (
    <>
      {!DEMO_MODE && <LabToolDialogs />}
      {/* Web tabs stay mounted while hidden so Grafana keeps its state. */}
      {portalContainer && webTabs.length > 0 && createPortal(
        <Suspense fallback={null}>
          {webTabs.map((tab) => (
            <WebTabPanel key={tab.id} tab={tab} active={tab.id === activeWebTab?.id} />
          ))}
        </Suspense>,
        portalContainer
      )}

      {/* Lab overlays (agents, lenses, units) stay mounted but hidden on file/web tabs. */}
      {portalContainer && sessionId && !DEMO_MODE && createPortal(
        <div style={{ display: activeFileTab || activeWebTab ? "none" : "contents" }}>
          <CanvasValidationSummary issues={validationIssues} onClose={() => setValidationIssues([])} />
          <CanvasDeploymentProgress progress={deploymentProgress} />
          <UnitsDock
            sessionId={sessionId}
            refreshKey={activeTabId ?? undefined}
            onRefresh={refreshCanvas}
            onToast={addToast}
            onOpenUnit={(unit: UnitInfo) =>
              void handleOpenLab(
                {
                  topologyId: `standalone:local::${unit.path}`,
                  labName: unit.name,
                  yamlPath: unit.path,
                  source: "standalone"
                },
                // Unit layouts keep the coordinates of the lab they were
                // drawn in — fit the viewport or the canvas looks blank.
                { fitView: true }
              )
            }
          />
          <CanvasLabOverlays container={portalContainer} sessionId={sessionId} onToast={addToast} onRefresh={refreshCanvas} />
          <NetlabLenses
            sessionId={sessionId}
            container={portalContainer}
            state={netlabLenses}
            themeMode={themeMode}
            onToast={addToast}
          />
        </div>,
        portalContainer
      )}

      <SessionDockOverlay
        portalContainer={portalContainer}
        sessionId={sessionId}
        sessionDock={sessionDock}
        openShell={openShell}
        handleSessionPopOut={handleSessionPopOut}
      />
    </>
  );
}

/* Session dock lives in the canvas overlay container but renders for file tabs too (VS Code-style panel over the
   editor) so shells and log streams survive tab switches: its layer sits above documents and the canvas toolbar. */
function SessionDockOverlay({ portalContainer, sessionId, sessionDock, openShell, handleSessionPopOut }: Pick<
  AppCanvasOverlaysProps,
  "portalContainer" | "sessionId" | "sessionDock" | "openShell" | "handleSessionPopOut"
>) {
  if (!portalContainer || !sessionId || DEMO_MODE || sessionDock.tabs.length === 0) return null;
  return createPortal(
    <Box sx={{ position: "absolute", inset: 0, zIndex: SESSION_DOCK_LAYER_Z, pointerEvents: "none" }}>
    <Suspense fallback={null}>
      <SessionDock
        sessionId={sessionId}
        tabs={sessionDock.tabs}
        activeKey={sessionDock.activeKey}
        open={sessionDock.open}
        onSelect={sessionDock.selectTab}
        onClose={sessionDock.closeTab}
        onToggleOpen={() => sessionDock.setOpen((value) => !value)}
        onOpenShell={openShell}
        onOpenMulti={() => sessionDock.openTab("multi", "nodes")}
        onNewTerminal={sessionDock.openTerminal}
        onPopOut={handleSessionPopOut}
      />
    </Suspense>
    </Box>,
    portalContainer
  );
}
