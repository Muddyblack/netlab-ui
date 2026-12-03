import { useEffect, useState, type ReactNode } from "react";
import { Alert, Box, Button, Card, CardActionArea, Chip, Divider, Stack, Switch, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import DarkModeIcon from "@mui/icons-material/DarkMode";
import LightModeIcon from "@mui/icons-material/LightMode";
import NotificationsActiveIcon from "@mui/icons-material/NotificationsActive";
import NotificationsOffIcon from "@mui/icons-material/NotificationsOff";
import type { AppThemeMode } from "../../theme";
import { isReservedShortcutKey, quickOpenShortcut, terminalShortcut, terminalShortcutLabel, type ShortcutStore } from "../../app/terminalShortcut";
import { setWebPageTarget, useWebPageTarget, type WebPageTarget } from "../../host/webTabStore";

/** Where Grafana dashboards open: a tab next to the lab tabs, or a new browser tab. */
function WebPageTargetSetting() {
  const target = useWebPageTarget();
  return (
    <Box>
      <Typography variant="subtitle2" gutterBottom sx={{ fontWeight: 650 }}>
        Open Dashboards In
      </Typography>
      <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1.5 }}>
        Where the Grafana dashboards from Monitoring open. A netlab tab keeps them next to the lab; a browser tab gives
        them the whole window.
      </Typography>
      <ToggleButtonGroup
        exclusive
        size="small"
        value={target}
        onChange={(_event, value: WebPageTarget | null) => value && setWebPageTarget(value)}
      >
        <ToggleButton value="app">netlab tab</ToggleButton>
        <ToggleButton value="browser">New browser tab</ToggleButton>
      </ToggleButtonGroup>
    </Box>
  );
}

/** Pick the key for one app shortcut: press it while this is listening. */
function ShortcutSetting({ title, description, store }: { title: string; description: string; store: ShortcutStore }) {
  const shortcut = store.use();
  const [listening, setListening] = useState(false);
  useEffect(() => {
    if (!listening) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") return setListening(false);
      if (isReservedShortcutKey(event)) return undefined;
      store.set(store.fromEvent(event));
      return setListening(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [listening, store]);
  const isDefault = shortcut === store.defaultShortcut;
  return (
    <Box>
      <Typography variant="subtitle2" gutterBottom sx={{ fontWeight: 650 }}>
        {title}
      </Typography>
      <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1.5 }}>
        {description}
      </Typography>
      <Card variant="outlined" sx={{ p: 2 }}>
        <Stack direction="row" spacing={2} useFlexGap sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
          <Box>
            <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
              {listening ? "Press the key to use (Esc cancels)…" : terminalShortcutLabel(shortcut)}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {isDefault ? "Default" : `Default is ${terminalShortcutLabel(store.defaultShortcut)}`}
            </Typography>
          </Box>
          <Stack direction="row" spacing={1}>
            <Button size="small" variant="outlined" onClick={() => setListening((value) => !value)}>{listening ? "Cancel" : "Change"}</Button>
            <Button size="small" disabled={isDefault} onClick={() => store.set(store.defaultShortcut)}>Reset</Button>
          </Stack>
        </Stack>
      </Card>
    </Box>
  );
}

function describeNotificationText(notificationsEnabled: boolean, notificationPermission: NotificationPermission | "unavailable"): string {
  if (notificationPermission === "denied") return "Notifications blocked by browser settings";
  if (notificationsEnabled) return "Desktop notifications are active";
  return "System notifications for netlab background jobs";
}

function ThemeOptionCard({
  active,
  onSelect,
  icon,
  title,
  description
}: {
  active: boolean;
  onSelect: () => void;
  icon: ReactNode;
  title: string;
  description: string;
}) {
  return (
    <Card
      variant={active ? "elevation" : "outlined"}
      elevation={active ? 4 : 0}
      sx={{
        flex: 1,
        border: active ? 2 : 1,
        borderColor: active ? "primary.main" : "divider"
      }}
    >
      <CardActionArea onClick={active ? undefined : onSelect} sx={{ p: 2 }}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
          <Box sx={{ color: active ? "primary.main" : "text.secondary" }}>{icon}</Box>
          <Box sx={{ flex: 1 }}>
            <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>{title}</Typography>
            <Typography variant="caption" color="text.secondary">{description}</Typography>
          </Box>
          {active && <Chip size="small" color="primary" label="Active" />}
        </Stack>
      </CardActionArea>
    </Card>
  );
}

export interface SettingsGeneralTabProps {
  themeMode: AppThemeMode;
  onToggleTheme: () => void;
  notificationsSupported: boolean;
  notificationsEnabled: boolean;
  notificationPermission: NotificationPermission | "unavailable";
  onToggleNotifications: () => void;
}

export function SettingsGeneralTab({
  themeMode,
  onToggleTheme,
  notificationsSupported,
  notificationsEnabled,
  notificationPermission,
  onToggleNotifications
}: SettingsGeneralTabProps) {
  const notificationText = describeNotificationText(notificationsEnabled, notificationPermission);

  return (
    <Stack spacing={3.5}>
      <Box>
        <Typography variant="subtitle2" gutterBottom sx={{ fontWeight: 650 }}>
          Appearance Theme
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1.5 }}>
          Choose your preferred color scheme for netlab GUI.
        </Typography>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={{ xs: 1.5, sm: 2 }}>
          <ThemeOptionCard
            active={themeMode === "dark"}
            onSelect={onToggleTheme}
            icon={<DarkModeIcon />}
            title="Dark Mode"
            description="Sleek, dark contrast canvas"
          />
          <ThemeOptionCard
            active={themeMode === "light"}
            onSelect={onToggleTheme}
            icon={<LightModeIcon />}
            title="Light Mode"
            description="Clean high-contrast theme"
          />
        </Stack>
      </Box>

      <Divider />

      <ShortcutSetting
        title="Terminal Shortcut"
        description="The key that shows or hides the terminal panel, together with Ctrl (Cmd on a Mac). With Shift it opens another terminal. The default is the backtick, which some keyboard layouts (German, for one) don't have as a plain key: pick any other key there."
        store={terminalShortcut}
      />

      <Divider />

      <ShortcutSetting
        title="Quick Open Shortcut"
        description="The key that opens quick open (labs, files, nodes and commands), together with Ctrl (Cmd on a Mac). The default is P; where the browser keeps Ctrl+P for printing, pick another key, such as Ö. The search button in the toolbar opens it too."
        store={quickOpenShortcut}
      />

      <Divider />

      <WebPageTargetSetting />

      <Divider />

      <Box>
        <Typography variant="subtitle2" gutterBottom sx={{ fontWeight: 650 }}>
          System Notifications
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1.5 }}>
          Receive desktop notifications when background netlab create, up, or destroy commands complete.
        </Typography>
        <Card variant="outlined" sx={{ p: 2 }}>
          <Stack direction="row" spacing={2} sx={{ alignItems: "center", justifyContent: "space-between" }}>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
              <Box sx={{ color: notificationsEnabled ? "warning.main" : "text.secondary" }}>
                {notificationsEnabled ? <NotificationsActiveIcon /> : <NotificationsOffIcon />}
              </Box>
              <Box>
                <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                  Desktop Notifications
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {notificationText}
                </Typography>
              </Box>
            </Stack>
            <Switch
              checked={notificationsEnabled}
              onChange={onToggleNotifications}
              disabled={!notificationsSupported || notificationPermission === "denied"}
            />
          </Stack>
          {notificationPermission === "denied" && (
            <Alert severity="warning" sx={{ mt: 1.5, py: 0.5 }}>
              Notifications are currently blocked in your browser settings for this site.
            </Alert>
          )}
        </Card>
      </Box>
    </Stack>
  );
}
