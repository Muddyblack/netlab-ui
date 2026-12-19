import { useEffect, useState, useSyncExternalStore } from "react";
import {
  applyStandaloneAppearance,
  effectiveStandaloneTheme,
  persistStandaloneAppearance,
  readStandaloneAppearance,
  watchStandaloneAppearance,
  type StandaloneAppearance
} from "@containerlab/clab-ui/workspace/state";

export type AppThemeMode = "light" | "dark";

export function parseThemeMode(value: unknown): AppThemeMode | undefined {
  return value === "light" || value === "dark" ? value : undefined;
}

export function getSystemThemeMode(): AppThemeMode {
  if (typeof window === "undefined") {
    return "dark";
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** The light/dark mode the stored appearance (mode "system" included) resolves to right now. */
export function resolveThemeMode(): AppThemeMode {
  return effectiveStandaloneTheme(readStandaloneAppearance().mode);
}

/** An explicit light/dark choice was stored (as opposed to following the system). */
export function readPersistedThemeMode(): AppThemeMode | undefined {
  const mode = readStandaloneAppearance().mode;
  return mode === "system" ? undefined : mode;
}

export function persistThemeMode(mode: AppThemeMode): void {
  persistStandaloneAppearance({ ...readStandaloneAppearance(), mode });
}

/** Saves the appearance (mode, per-mode theme ids, custom themes), repaints and notifies subscribers. */
export function setAppearance(next: StandaloneAppearance): void {
  persistStandaloneAppearance(next);
  applyResolvedThemeVars(effectiveStandaloneTheme(next.mode));
  for (const listener of listeners) listener();
}

const listeners = new Set<() => void>();
let cachedAppearance: StandaloneAppearance | undefined;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const stop = watchStandaloneAppearance(() => {
    cachedAppearance = undefined;
    applyResolvedThemeVars(resolveThemeMode());
    listener();
  });
  return () => {
    listeners.delete(listener);
    stop();
  };
}

function snapshot(): StandaloneAppearance {
  // useSyncExternalStore needs a stable reference between changes.
  const fresh = readStandaloneAppearance();
  if (!cachedAppearance || JSON.stringify(cachedAppearance) !== JSON.stringify(fresh)) cachedAppearance = fresh;
  return cachedAppearance;
}

/** The stored appearance, live: re-renders when this or another window changes it. */
export function useStandaloneAppearance(): StandaloneAppearance {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/**
 * Our additions to clab-ui's palette, per mode (it sets its variables inline on <html>, so ours go there too).
 *  - `--netlab-ui-on-*`: text on a filled error/warning/success/info chip or button. clab-ui reuses VS Code's
 *    validation foregrounds for that, made for the dark validation backgrounds, not the bright palette colors:
 *    white on salmon or green in dark mode (~2:1), #333 on dark red in light mode.
 *  - `--netlab-ui-status-shade`: how much black to mix into a fixed status color (#22c55e, #f59e0b, ...) used as
 *    text. They are tuned for the dark theme; on white they fall to ~2:1. 45% brings the palest to 5:1.
 */
const EXTRA_VARS: Record<AppThemeMode, Record<string, string>> = {
  dark: {
    "--netlab-ui-on-error": "#1e1e1e",
    "--netlab-ui-on-warning": "#1e1e1e",
    "--netlab-ui-on-success": "#1e1e1e",
    "--netlab-ui-on-info": "#1e1e1e",
    "--netlab-ui-status-shade": "0%",
  },
  light: {
    "--netlab-ui-on-error": "#ffffff",
    "--netlab-ui-on-warning": "#1e1e1e",
    "--netlab-ui-on-success": "#ffffff",
    "--netlab-ui-on-info": "#1e1e1e",
    "--netlab-ui-status-shade": "45%",
  },
};

/** A fixed status color made readable as text in the current mode (unchanged in dark, darker in light). */
export const statusText = (color: string): string =>
  `color-mix(in srgb, ${color}, black var(--netlab-ui-status-shade, 0%))`;

/** netlab's orange accent. Painted over the stock themes only; any other preset or custom theme keeps its own accent. */
const BRAND_VARS: Record<string, string> = {
  "--clab-ui-button-background": "#ff9800",
  "--vscode-button-background": "#ff9800",
  "--vscode-button-hoverBackground": "#fb8c00",
  "--vscode-focusBorder": "#ff9800",
  "--clab-ui-focus-border": "#ff9800",
  "--vscode-badge-background": "rgba(255, 152, 0, 0.2)",
  "--vscode-textLink-foreground": "#ffb300",
  "--vscode-textLink-activeForeground": "#ffc247",
  "--vscode-progressBar-background": "#ff9800",
  "--vscode-list-focusOutline": "#ff9800"
};
const BRANDED_THEMES = new Set(["light-modern", "light-classic", "dark-modern", "black"]);

export interface VscodeThemePayload {
  mode: AppThemeMode;
  bodyClass?: string;
  vars: Record<string, string>;
}

export function isVscodeWebview(): boolean {
  if (typeof window === "undefined" || window.parent === window) return false;
  const params = new URLSearchParams(window.location.search);
  return params.has("vscode") || params.has("vscodeChat");
}

export function useVscodeTheme(): VscodeThemePayload | null {
  const [theme, setTheme] = useState<VscodeThemePayload | null>(null);
  useEffect(() => {
    if (!isVscodeWebview()) return;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent) return;
      const data = event.data as { type?: string; mode?: unknown; bodyClass?: unknown; vars?: unknown } | null;
      if (data?.type !== "netlab-ui.vscodeTheme" || !data.vars || typeof data.vars !== "object") return;
      const mode = parseThemeMode(data.mode) ?? getSystemThemeMode();
      const vars: Record<string, string> = {};
      for (const [key, value] of Object.entries(data.vars)) {
        if (key.startsWith("--vscode-") && typeof value === "string") vars[key] = value;
      }
      setTheme({ mode, bodyClass: typeof data.bodyClass === "string" ? data.bodyClass : undefined, vars });
    };
    window.addEventListener("message", onMessage);
    // Ask the VS Code host for the current theme in case its initial load message fired before mount.
    window.parent.postMessage("netlab-ui.requestVscodeTheme", "*");
    return () => window.removeEventListener("message", onMessage);
  }, []);
  return theme;
}

const VSCODE_BODY_CLASSES = ["vscode-light", "vscode-dark", "vscode-high-contrast", "vscode-high-contrast-light"];

export function applyVscodeThemeVars(payload: VscodeThemePayload | null): void {
  if (!payload) {
    applyResolvedThemeVars(getSystemThemeMode());
    return;
  }
  const root = document.documentElement;
  for (const name of Array.from(root.style)) {
    if (name.startsWith("--clab-ui-")) root.style.removeProperty(name);
  }
  for (const [key, value] of Object.entries(payload.vars)) {
    root.style.setProperty(key, value);
  }
  for (const [key, value] of Object.entries(EXTRA_VARS[payload.mode])) root.style.setProperty(key, value);
  root.style.colorScheme = payload.mode;
  root.dataset.theme = payload.mode;
  document.body.classList.remove(...VSCODE_BODY_CLASSES);
  for (const cls of (payload.bodyClass ?? "").split(/\s+/)) {
    if (VSCODE_BODY_CLASSES.includes(cls)) document.body.classList.add(cls);
  }
}

export function applyResolvedThemeVars(mode?: AppThemeMode): void {
  // Paints the selected theme (any of clab-ui's built-ins or a custom one) and returns the mode it ended up in.
  const appearance = readStandaloneAppearance();
  const painted = applyStandaloneAppearance(appearance, mode);
  const root = document.documentElement;
  for (const [key, value] of Object.entries(EXTRA_VARS[painted])) root.style.setProperty(key, value);
  const themeId = painted === "light" ? appearance.lightTheme : appearance.darkTheme;
  const branded = BRANDED_THEMES.has(themeId);
  for (const [key, value] of Object.entries(BRAND_VARS)) {
    if (branded) root.style.setProperty(key, value);
    else if (root.style.getPropertyValue(key) === value) root.style.removeProperty(key);
  }
}
