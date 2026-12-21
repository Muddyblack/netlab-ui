// What a browser window gives this app and a VS Code webview does not: popups,
// links, and local storage that is still there next time. In VS Code these go
// to the extension (vscode/src/webviews/pageMessages.ts); elsewhere this module
// does nothing. Imported first in main.tsx: preferences have to be in place
// before any other module reads them.
const OPEN_EXTERNAL_MESSAGE = "netlab-ui.openExternal";
const OPEN_DOCUMENT_MESSAGE = "netlab-ui.openDocument";
const OPEN_PAGE_MESSAGE = "netlab-ui.openPage";
const OPEN_WEB_PAGE_MESSAGE = "netlab-ui.openWebPage";
const OPEN_TERMINAL_MESSAGE = "netlab-ui.openTerminal";
const SAVE_PREFERENCE_MESSAGE = "netlab-ui.savePreference";

/** Not preferences: sign-in, caches, and which labs are open (each VS Code tab has its own). */
const NOT_KEPT = new Set([
  "netlab.apiToken",
  "netlab.apiBase",
  "netlab-ui.lastHealth",
  "netlab:open-tabs-v1",
  "netlab:last-open-lab"
]);

export function inVscode(): boolean {
  return typeof window !== "undefined" && window.parent !== window && new URLSearchParams(window.location.search).has("vscode");
}

function post(message: Record<string, unknown>): void {
  window.parent.postMessage(message, "*");
}

/** Show generated output (a graph, a report) in VS Code's own editor: true when the extension took it. */
export function openVscodeDocument(name: string, content: string): boolean {
  if (!inVscode()) return false;
  post({ type: OPEN_DOCUMENT_MESSAGE, name, content });
  return true;
}

/** Open this app with other query parameters (a popped-out terminal) in its own VS Code tab: true when the extension took it. */
export function openVscodePage(params: Record<string, string>, title: string): boolean {
  if (!inVscode()) return false;
  post({ type: OPEN_PAGE_MESSAGE, params, title });
  return true;
}

/** Show a web page (Grafana) in its own VS Code tab: true when the extension took it. */
export function openVscodeWebPage(url: string, title: string): boolean {
  if (!inVscode()) return false;
  post({ type: OPEN_WEB_PAGE_MESSAGE, url, title });
  return true;
}

/** `target`: the node of a shell, the id of an agent. */
export interface VscodeTerminal {
  kind: "shell" | "agent" | "terminal";
  target: string;
  sessionId: string;
  mcp?: boolean;
  yolo?: boolean;
}

/** Run a node shell, an AI agent or a plain shell in VS Code's own terminal: true when the extension took it. */
export function openVscodeTerminal(terminal: VscodeTerminal): boolean {
  if (!inVscode()) return false;
  post({ type: OPEN_TERMINAL_MESSAGE, ...terminal });
  return true;
}

function restorePreferences(): void {
  const saved = new URLSearchParams(window.location.hash.slice(1)).get("preferences");
  if (saved === null) return;
  window.history.replaceState(null, "", window.location.pathname + window.location.search);
  for (const [key, value] of Object.entries(JSON.parse(saved) as Record<string, unknown>)) {
    if (typeof value === "string" && !NOT_KEPT.has(key)) window.localStorage.setItem(key, value);
  }
}

function keepPreferences(): void {
  const { setItem, removeItem } = Storage.prototype;
  Storage.prototype.setItem = function (key: string, value: string) {
    const changed = this === window.localStorage && !NOT_KEPT.has(key) && this.getItem(key) !== String(value);
    setItem.call(this, key, value);
    if (changed) post({ type: SAVE_PREFERENCE_MESSAGE, key, value: String(value) });
  };
  Storage.prototype.removeItem = function (key: string) {
    const changed = this === window.localStorage && !NOT_KEPT.has(key) && this.getItem(key) !== null;
    removeItem.call(this, key);
    if (changed) post({ type: SAVE_PREFERENCE_MESSAGE, key, value: null });
  };
}

/** VS Code's webview sandbox blocks popups without a word, so web links open in the user's browser through the extension. */
function openLinksOutside(): void {
  const nativeOpen = window.open.bind(window);
  window.open = (url, target, features) => {
    const address = url ? new URL(String(url), window.location.href) : null;
    if (!address?.protocol.startsWith("http")) return nativeOpen(url, target, features);
    post({ type: OPEN_EXTERNAL_MESSAGE, url: address.href });
    return null;
  };
  window.addEventListener("click", (event) => {
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
    if (!link || event.defaultPrevented || link.hasAttribute("download") || !link.protocol.startsWith("http")) return;
    if (link.target !== "_blank" && link.origin === window.location.origin) return;
    event.preventDefault();
    post({ type: OPEN_EXTERNAL_MESSAGE, url: link.href });
  });
}

if (inVscode()) {
  try {
    restorePreferences();
    keepPreferences();
  } catch {
    // Storage is blocked or the preferences are unreadable: the defaults apply.
  }
  openLinksOutside();
}
