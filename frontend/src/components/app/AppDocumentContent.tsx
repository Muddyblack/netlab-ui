import { Suspense, lazy } from "react";
import { Box } from "@mui/material";
import type { OpenFileTab, OpenWebTab } from "../../lifecycle/types";
import type { AppThemeMode } from "../../theme";
import { DOCUMENT_LAYER_Z } from "./layers";

// Monaco stays out of the eager import graph (and is imported from `monaco-editor` directly, never from clab-ui's
// monaco entry: see the two-instance rule in AGENTS.md).
const FileEditorTabPanel = lazy(() =>
  import("../FileEditorTabPanel").then((m) => ({ default: m.FileEditorTabPanel }))
);

interface AppDocumentContentProps {
  activeFileTab: OpenFileTab | null;
  activeWebTab: OpenWebTab | null;
  themeMode: AppThemeMode;
  onChange: (tabId: string, content: string) => void;
  onClose: (tabId: string) => void;
  onSave: (tabId: string) => void;
  onReload: (tabId: string) => void;
}

/**
 * clab-ui's `slots.content`: the active document, shown instead of the canvas (which stays mounted underneath).
 * Returns null on a lab tab so the canvas shows. Web tabs only get an opaque backdrop here: their iframes live in
 * the canvas overlays so they stay mounted (Grafana keeps its state) while another tab is active.
 */
export function documentContent({ activeFileTab, activeWebTab, themeMode, onChange, onClose, onSave, onReload }: AppDocumentContentProps) {
  if (!activeFileTab && !activeWebTab) return null;
  return (
    <Box
      data-testid="document-content"
      sx={{ position: "absolute", inset: 0, zIndex: DOCUMENT_LAYER_Z, bgcolor: "background.default" }}
    >
      {activeFileTab && (
        <Suspense fallback={null}>
          <FileEditorTabPanel tab={activeFileTab} themeMode={themeMode} onChange={onChange} onClose={onClose} onSave={onSave} onReload={onReload} />
        </Suspense>
      )}
    </Box>
  );
}
