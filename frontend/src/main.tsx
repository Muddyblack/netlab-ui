import "./host/vscodeWindow"; // first: see there
import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { apiTokenRequired, installApiAuth } from "./api/endpoint";
import { TokenRequired } from "./components/app/TokenRequired";
import { applyResolvedThemeVars, readPersistedThemeMode, resolveThemeMode } from "./theme";
import EditorWorker from "@containerlab/clab-ui/monaco/editor-worker?worker";
import JsonWorker from "@containerlab/clab-ui/monaco/json-worker?worker";
import YamlWorker from "@containerlab/clab-ui/monaco/yaml-worker?worker";

const monacoGlobal = globalThis as typeof globalThis & {
  MonacoEnvironment?: {
    getWorker: (workerId: string, label: string) => Worker;
  };
};

if (!monacoGlobal.MonacoEnvironment) {
  monacoGlobal.MonacoEnvironment = {
    getWorker: (_workerId: string, label: string) => {
      if (label === "json") return new JsonWorker();
      if (label === "yaml") return new YamlWorker();
      return new EditorWorker();
    }
  };
}

function syncThemeVars(): void {
  applyResolvedThemeVars(resolveThemeMode());
}

installApiAuth();

// Initialize theme variables before mounting React and keep them synced.
syncThemeVars();
// Paint the themed background before React mounts — otherwise a pop-out
// session window (a bare, fast-loading page) flashes white for a beat.
document.body.style.backgroundColor = "var(--vscode-editor-background, #1e1e1e)";

// The left-side explorer panel (isDevMock) and the palette panel conflict when
// the palette is on the left. Force the palette to the right side so the
// explorer is always visible.
try {
  if (window.localStorage.getItem("contextPanelSide") === "left") {
    window.localStorage.removeItem("contextPanelSide");
  }
} catch { /* ignore */ }

if (typeof window !== "undefined") {
  const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
  const handleThemeChange = () => {
    if (!readPersistedThemeMode()) {
      syncThemeVars();
    }
  };

  if (typeof mediaQuery.addEventListener === "function") {
    mediaQuery.addEventListener("change", handleThemeChange);
  } else {
    mediaQuery.addListener(handleThemeChange);
  }
}

// ?popout=shell|logs|multi|agent|terminal renders a single session in its own window instead of the
// full app — the session dock's "move to its own window" target.
const POPOUT_KINDS = ["shell", "logs", "multi", "agent", "terminal"] as const;
function resolvePopout(): { kind: (typeof POPOUT_KINDS)[number]; node: string; sessionId: string } | null {
  const params = new URLSearchParams(window.location.search);
  const kind = POPOUT_KINDS.find((candidate) => candidate === params.get("popout"));
  const node = params.get("node");
  const sessionId = params.get("sessionId");
  if (!kind || !node || !sessionId) return null;
  return { kind, node, sessionId };
}

const popout = resolvePopout();
const SessionPopout = lazy(() => import("./terminal/SessionPopout").then((m) => ({ default: m.SessionPopout })));

let rootContent = <App />;
if (popout) {
  rootContent = (
    <Suspense fallback={null}>
      <SessionPopout kind={popout.kind} node={popout.node} sessionId={popout.sessionId} />
    </Suspense>
  );
}

// A backend in token-only mode serves this page to anyone, but the API only to the token's holder.
void apiTokenRequired().then((required) => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      {required ? <TokenRequired /> : rootContent}
    </StrictMode>,
  );
});
