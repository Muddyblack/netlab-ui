import type { ReactNode } from "react";
import { Box, IconButton, Tooltip } from "@mui/material";
import MenuIcon from "@mui/icons-material/Menu";
import MenuOpenIcon from "@mui/icons-material/MenuOpen";

/** Same height as clab-ui's own header bars (its `headerBarHeight`), so the row lines up with the explorer's. */
export const APP_HEADER_HEIGHT = 36;

interface AppHeaderProps {
  explorerOpen: boolean;
  onToggleExplorer: () => void;
  /** Hide the explorer toggle when the host (e.g. VS Code) provides its own sidebar. */
  hideExplorerToggle?: boolean;
  /** Document tabs, left-aligned; they scroll sideways when they do not fit. */
  tabs: ReactNode;
  /** Global actions, right-aligned. */
  actions: ReactNode;
}

/**
 * The shell's one slim header row, passed to clab-ui's App as `slots.header` (it sits above the canvas and the
 * document content): explorer toggle, document tabs, then the global actions.
 */
export function AppHeader({ explorerOpen, onToggleExplorer, hideExplorerToggle = false, tabs, actions }: AppHeaderProps) {
  const toggleLabel = explorerOpen ? "Hide explorer" : "Show explorer";
  return (
    <Box
      component="header"
      data-testid="app-header"
      sx={{
        display: "flex",
        alignItems: "stretch",
        height: APP_HEADER_HEIGHT,
        boxSizing: "border-box",
        borderBottom: 1,
        borderColor: "divider",
        bgcolor: "background.paper",
        color: "text.primary",
        minWidth: 0
      }}
    >
      {!hideExplorerToggle && (
        <Box sx={{ display: "flex", alignItems: "center", px: 0.5, flexShrink: 0, borderRight: 1, borderColor: "divider" }}>
          <Tooltip title={toggleLabel} arrow>
            <IconButton size="small" onClick={onToggleExplorer} aria-label={toggleLabel} aria-expanded={explorerOpen} data-testid="explorer-toggle">
              {explorerOpen ? <MenuOpenIcon fontSize="small" /> : <MenuIcon fontSize="small" />}
            </IconButton>
          </Tooltip>
        </Box>
      )}
      <Box sx={{ flex: 1, minWidth: 0, display: "flex", alignItems: "stretch" }}>{tabs}</Box>
      <Box sx={{ display: "flex", alignItems: "center", px: 0.75, flexShrink: 0 }}>{actions}</Box>
    </Box>
  );
}
