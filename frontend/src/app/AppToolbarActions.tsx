import { IconButton, Stack, Tooltip } from "@mui/material";
import NotificationsActiveIcon from "@mui/icons-material/NotificationsActive";
import NotificationsOffIcon from "@mui/icons-material/NotificationsOff";
import DashboardOutlinedIcon from "@mui/icons-material/DashboardOutlined";
import SearchIcon from "@mui/icons-material/Search";
import SettingsIcon from "@mui/icons-material/Settings";
import DarkModeOutlinedIcon from "@mui/icons-material/DarkModeOutlined";
import LightModeOutlinedIcon from "@mui/icons-material/LightModeOutlined";
import { NetlabMascot } from "../components/agents/NetlabMascot";
import { terminalShortcutLabel, useQuickOpenShortcut } from "./terminalShortcut";

import { blurTrigger } from "../utils/focus";

interface AppToolbarActionsProps {
  notificationsSupported: boolean;
  notificationsEnabled: boolean;
  notificationPermission: NotificationPermission | "unavailable";
  onToggleNotifications: () => void;
  onOpenSettings: () => void;
  onQuickOpen: () => void;
  onLabsOverview: () => void;
  assistantOpen: boolean;
  /** "connecting": the backend has not answered yet (it is retried); "absent": it runs without the feature. */
  assistantStatus: "connecting" | "ready" | "absent";
  hasLab: boolean;
  onToggleAssistant: () => void;
  themeMode: "light" | "dark";
  hideThemeToggle?: boolean;
  onToggleTheme: () => void;
  /** Phone: keep only what a phone is for (theme, settings); quick open, agents and notifications are desktop tools. */
  compact?: boolean;
}

function assistantTooltip(status: AppToolbarActionsProps["assistantStatus"], open: boolean, hasLab: boolean): string {
  if (status === "absent") return "AI agents are not available: this backend runs without the assistant feature";
  if (status === "connecting") return "AI agents: waiting for the backend, retrying (click to retry now)";
  const action = `${open ? "Close" : "Open"} AI agents: connect your own agent over MCP (Ctrl+I)`;
  return hasLab ? action : `${action}. The panel sits next to a lab: open one first`;
}

function notificationTooltipFor(notificationsEnabled: boolean, notificationPermission: NotificationPermission | "unavailable"): string {
  if (notificationPermission === "denied") return "Notifications blocked — allow them in this site's browser settings";
  if (notificationsEnabled) return "System notifications on — click to turn off";
  return "Enable system notifications for netlab jobs";
}

export function AppToolbarActions({
  notificationsSupported,
  notificationsEnabled,
  notificationPermission,
  onToggleNotifications,
  onOpenSettings,
  onQuickOpen,
  onLabsOverview,
  assistantOpen,
  assistantStatus,
  hasLab,
  onToggleAssistant,
  themeMode,
  hideThemeToggle = false,
  onToggleTheme,
  compact = false
}: AppToolbarActionsProps) {
  const notificationTooltip = notificationTooltipFor(notificationsEnabled, notificationPermission);
  const quickOpenShortcut = useQuickOpenShortcut();

  return (
    <Stack direction="row" spacing={0.25} sx={{ alignItems: "center" }}>
      {!compact && <Tooltip title={`Quick open: labs, files, nodes and commands (${terminalShortcutLabel(quickOpenShortcut)})`} arrow>
        <IconButton
          size="small"
          onClick={(e) => {
            blurTrigger(e.currentTarget);
            onQuickOpen();
          }}
          aria-label="Quick open"
        >
          <SearchIcon fontSize="small" />
        </IconButton>
      </Tooltip>}

      <Tooltip title="Labs overview" arrow>
        <IconButton
          size="small"
          onClick={(e) => {
            blurTrigger(e.currentTarget);
            onLabsOverview();
          }}
          aria-label="Labs overview"
        >
          <DashboardOutlinedIcon fontSize="small" />
        </IconButton>
      </Tooltip>

      {/* Always shown: it is the way into the AI agents panel. What it can do right now is in the tooltip. */}
      {!compact && <Tooltip title={assistantTooltip(assistantStatus, assistantOpen, hasLab)} arrow>
        <span>
          <IconButton
            size="small"
            onClick={onToggleAssistant}
            disabled={assistantStatus === "absent"}
            color={assistantOpen ? "warning" : "default"}
            aria-label={assistantOpen ? "Close AI agents panel" : "Open AI agents panel"}
            sx={assistantStatus === "absent" ? undefined : { opacity: assistantStatus === "connecting" ? 0.6 : 1, "&:hover": { opacity: 1 } }}
          >
            <NetlabMascot size={20} state={assistantOpen ? "idle" : "sleeping"} />
          </IconButton>
        </span>
      </Tooltip>}

      {notificationsSupported && !compact && (
        <Tooltip title={notificationTooltip} arrow>
          <IconButton
            size="small"
            onClick={onToggleNotifications}
            color={notificationsEnabled ? "warning" : "default"}
            aria-label={notificationsEnabled ? "Disable system notifications" : "Enable system notifications"}
          >
            {notificationsEnabled
              ? <NotificationsActiveIcon fontSize="small" />
              : <NotificationsOffIcon fontSize="small" />}
          </IconButton>
        </Tooltip>
      )}

      {!hideThemeToggle && (
        <Tooltip title={themeMode === "dark" ? "Switch to light theme" : "Switch to dark theme"} arrow>
          <IconButton
            size="small"
            onClick={(e) => {
              blurTrigger(e.currentTarget);
              onToggleTheme();
            }}
            aria-label={themeMode === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            data-testid="theme-toggle"
          >
            {themeMode === "dark" ? <LightModeOutlinedIcon fontSize="small" /> : <DarkModeOutlinedIcon fontSize="small" />}
          </IconButton>
        </Tooltip>
      )}

      <Tooltip title="Settings & Preferences" arrow>
        <IconButton
          size="small"
          onClick={(e) => {
            blurTrigger(e.currentTarget);
            onOpenSettings();
          }}
          aria-label="Settings & Preferences"
        >
          <SettingsIcon fontSize="small" />
        </IconButton>
      </Tooltip>
    </Stack>
  );
}
