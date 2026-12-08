import { useRef, type ReactNode } from "react";
import { Box } from "@mui/material";
import { App as ClabUiApp, type AppLayoutOptions } from "@containerlab/clab-ui";
import type { createClabUiRuntime, ClabUiRuntime } from "@containerlab/clab-ui/host";
import { NodeEditorSessionProvider } from "../node-editor/NodeEditorSessionContext";
import { INITIAL_GRAPH_DATA } from "../../icons";
import { useCanvasOverlayContainer } from "../../hooks/useCanvasOverlayContainer";

interface AppCanvasAreaProps {
  runtime: ReturnType<typeof createClabUiRuntime> | null;
  appRuntime: ClabUiRuntime;
  sessionId: string | null;
  /** The shell's composition, through clab-ui's public layout slots. */
  slots: NonNullable<AppLayoutOptions["slots"]>;
  /** Canvas overlays, given the editor region to portal into once clab-ui has rendered it. */
  overlays: (container: HTMLElement | null) => ReactNode;
}

/** clab-ui's App, composed with the shell's slots, inside a wrapper the shell owns. */
export function AppCanvasArea({ runtime, appRuntime, sessionId, slots, overlays }: AppCanvasAreaProps) {
  const scopeRef = useRef<HTMLDivElement>(null);
  const overlayContainer = useCanvasOverlayContainer(scopeRef);

  return (
    <Box ref={scopeRef} sx={{ flex: 1, minWidth: 0, height: "100%", position: "relative" }}>
      {runtime && (
        <NodeEditorSessionProvider value={sessionId}>
          <ClabUiApp initialData={INITIAL_GRAPH_DATA} runtime={appRuntime} slots={slots} />
        </NodeEditorSessionProvider>
      )}
      {overlays(overlayContainer)}
    </Box>
  );
}
