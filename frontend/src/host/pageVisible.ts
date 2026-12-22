import { inVscode, isFromVscode } from "./vscodeWindow";

const PANEL_VISIBLE_MESSAGE = "netlab-ui.panelVisible";

// VS Code keeps hidden tabs alive and does not tell the page inside, so the
// extension does. Browsers have document.hidden.
let panelVisible = true;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

if (inVscode()) {
  window.addEventListener("message", (event) => {
    const data = event.data as { type?: unknown; visible?: unknown } | null;
    if (!isFromVscode(event) || data?.type !== PANEL_VISIBLE_MESSAGE) return;
    panelVisible = data.visible !== false;
    notify();
  });
}
if (typeof document !== "undefined") document.addEventListener("visibilitychange", notify);

/** Can anyone see this page? Polling for live data can wait while nobody can. */
export function isPageVisible(): boolean {
  return panelVisible && !document.hidden;
}

/** Calls back when the page is shown or hidden; returns the function that stops it. */
export function onPageVisibility(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
