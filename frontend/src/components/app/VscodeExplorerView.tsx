import { Suspense, lazy, useEffect } from "react";
import { Box } from "@mui/material";
import { ClabUiRuntimeProvider, type ClabUiRuntime } from "@containerlab/clab-ui/host";
import { EXPLORER_READY_MESSAGE } from "../../host/vscodeExplorerBridge";
import { postToVscode } from "../../host/vscodeWindow";

const ContainerlabExplorerView = lazy(() =>
  import("@containerlab/clab-ui/explorer").then((m) => ({ default: m.ContainerlabExplorerView }))
);

/** Sent as soon as the app starts (before the backend check), so the sidebar knows this UI supports it. */
export function useAnnounceExplorerView(enabled: boolean) {
  useEffect(() => {
    if (enabled) postToVscode(EXPLORER_READY_MESSAGE);
  }, [enabled]);
}

/**
 * The VS Code sidebar (`?vscodeView=explorer`): clab-ui's explorer filling the view, like the containerlab
 * extension's Explorer webview. Its actions are forwarded to the canvas panel (see vscodeExplorerBridge).
 */
export function VscodeExplorerView({ runtime }: { runtime: ClabUiRuntime }) {
  return (
    <Box
      data-testid="vscode-explorer-view"
      sx={{ height: "100vh", width: "100vw", overflow: "hidden", bgcolor: "background.default", color: "text.primary" }}
    >
      <ClabUiRuntimeProvider runtime={runtime}>
        <Suspense fallback={null}>
          <ContainerlabExplorerView />
        </Suspense>
      </ClabUiRuntimeProvider>
    </Box>
  );
}
