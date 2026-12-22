import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { Box, IconButton, Tooltip, Typography } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import { getApiWsBase } from "../api/endpoint";
import { readNumber, writeStored } from "../utils/storage";
import { TouchKeys } from "./TouchKeys";

const FONT_SIZE_KEY = "netlab.terminal.fontSize";
const MIN_FONT_SIZE = 11;
const MAX_FONT_SIZE = 18;
const DEFAULT_FONT_SIZE = 13;

const clampFontSize = (value: number) =>
  Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(value)));

function loadFontSize(): number {
  const raw = readNumber(FONT_SIZE_KEY, 0);
  return raw > 0 ? clampFontSize(raw) : DEFAULT_FONT_SIZE;
}

function createTerminal(): Terminal {
  const rootStyles = getComputedStyle(document.documentElement);
  const cssVar = (name: string, fallback: string) => rootStyles.getPropertyValue(name).trim() || fallback;
  return new Terminal({
    fontSize: loadFontSize(),
    convertEol: true,
    theme: {
      background: cssVar("--vscode-editor-background", "#1e1e1e"),
      foreground: cssVar("--vscode-editor-foreground", "#cccccc"),
      cursor: cssVar("--vscode-focusBorder", "#007fd4"),
    }
  });
}

export type SendBytes = (bytes: Uint8Array<ArrayBuffer>) => void;

export interface SocketTerminalProps {
  /** The WebSocket route of a PTY on the backend, query string included. A new path reconnects. */
  path: string;
  title: string;
  onClose?: () => void;
  /** Extra controls in the header, before the font size. */
  actions?: ReactNode;
  /** Gets what the user types; return true when it was handled and must not be sent. Read once per connection. */
  onInput?: (bytes: Uint8Array<ArrayBuffer>) => boolean;
  /** Runs once per connection; returns its cleanup. */
  onConnect?: (connection: { term: Terminal; host: HTMLElement; send: SendBytes }) => () => void;
  /** Sends to the current connection from outside. */
  sendRef?: RefObject<SendBytes | null>;
}

/** A terminal on a PTY of the backend: the common part of node shells (`Shell`) and full-screen programs (`PtyTerminal`). */
export function SocketTerminal({ path, title, onClose, actions, onInput, onConnect, sendRef }: SocketTerminalProps) {
  const ref = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const refitRef = useRef<(() => void) | null>(null);
  const theme = useTheme();
  const [fontSize, setFontSize] = useState(loadFontSize);

  const adjustFont = (delta: number) =>
    setFontSize((prev) => clampFontSize(delta === 0 ? DEFAULT_FONT_SIZE : prev + delta));

  useEffect(() => {
    const host = ref.current;
    if (!host) return;

    const term = createTerminal();
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host);
    // xterm's renderer has no dimensions while the dock is collapsed/hidden
    // or mid-teardown, and FitAddon then throws ("reading 'dimensions'").
    const safeFit = () => {
      if (host.clientWidth === 0 || host.clientHeight === 0) return;
      try { fit.fit(); } catch { /* renderer not ready yet; next resize refits */ }
    };
    safeFit();

    // Alt+Up / Alt+Down to resize, Alt+0 to reset — matches the clab app shortcuts.
    term.attachCustomKeyEventHandler((event) => {
      if (event.type !== "keydown" || !event.altKey) return true;
      if (event.key === "ArrowUp") return adjustFont(1), false;
      if (event.key === "ArrowDown") return adjustFont(-1), false;
      if (event.key === "0") return adjustFont(0), false;
      return true;
    });

    const ws = new WebSocket(`${getApiWsBase()}${path}`);
    ws.binaryType = "arraybuffer";
    const send: SendBytes = (bytes) => {
      if (ws.readyState === ws.OPEN) ws.send(bytes);
    };
    const sendSize = () => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ resize: { cols: term.cols, rows: term.rows } }));
    };
    const refit = () => {
      safeFit();
      sendSize();
    };
    ws.onmessage = (e) => term.write(typeof e.data === "string" ? e.data : new Uint8Array(e.data));
    ws.onopen = sendSize;
    term.onData((d) => {
      const bytes = new TextEncoder().encode(d);
      if (!onInput?.(bytes)) send(bytes);
    });

    termRef.current = term;
    refitRef.current = refit;
    if (sendRef) sendRef.current = send;
    const disconnect = onConnect?.({ term, host, send });

    window.addEventListener("resize", refit);
    // The dock host resizes without a window resize (drag handle, maximize,
    // collapse, tab switch) — refit whenever our own box changes size.
    const resizeObserver = new ResizeObserver(() => {
      if (host.clientHeight > 0) refit();
    });
    resizeObserver.observe(host);

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener("resize", refit);
      disconnect?.();
      if (sendRef) sendRef.current = null;
      refitRef.current = null;
      termRef.current = null;
      ws.close();
      term.dispose();
    };
  }, [path, theme.palette.mode]);

  // Apply font changes live without tearing down the connection.
  useEffect(() => {
    writeStored(FONT_SIZE_KEY, String(fontSize));
    if (!termRef.current) return;
    termRef.current.options.fontSize = fontSize;
    refitRef.current?.();
  }, [fontSize]);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", height: "100%", bgcolor: "background.default" }}>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          px: 2,
          py: 1,
          bgcolor: "var(--vscode-sideBar-background, #252526)",
          borderBottom: "1px solid var(--vscode-panel-border, #3c3c3c)",
        }}
      >
        <Typography variant="subtitle2" sx={{ fontFamily: "monospace", fontSize: "0.8rem", color: "text.primary" }}>
          {title}
        </Typography>
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
          {actions}
          <FontButton title="Decrease font size (Alt+Down)" label="A-" disabled={fontSize <= MIN_FONT_SIZE} onClick={() => adjustFont(-1)} />
          <Tooltip title="Reset font size (Alt+0)">
            <Typography
              onClick={() => adjustFont(0)}
              variant="caption"
              sx={{ cursor: "pointer", minWidth: 22, textAlign: "center", color: "text.secondary", "&:hover": { color: "text.primary" } }}
            >
              {fontSize}
            </Typography>
          </Tooltip>
          <FontButton title="Increase font size (Alt+Up)" label="A+" disabled={fontSize >= MAX_FONT_SIZE} onClick={() => adjustFont(1)} />
          {onClose && (
            <Typography
              onClick={onClose}
              variant="caption"
              sx={{ ml: 1, cursor: "pointer", opacity: 0.6, "&:hover": { opacity: 1 }, fontFamily: "sans-serif" }}
            >
              Close
            </Typography>
          )}
        </Box>
      </Box>
      <Box ref={ref} sx={{ flexGrow: 1, minHeight: 0, p: 1, "& .xterm": { height: "100%" } }} />
      <TouchKeys termRef={termRef} />
    </Box>
  );
}

function FontButton({ title, label, disabled, onClick }: { title: string; label: string; disabled: boolean; onClick: () => void }) {
  return (
    <Tooltip title={title}>
      <span>
        <IconButton size="small" onClick={onClick} disabled={disabled} sx={{ fontFamily: "monospace", fontSize: "0.9rem", width: 24, height: 24 }}>
          {label}
        </IconButton>
      </span>
    </Tooltip>
  );
}
