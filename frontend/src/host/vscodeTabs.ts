// In VS Code each lab gets its own editor tab, like the containerlab
// extension's topology viewer: the page in a tab shows the lab it was opened
// for (`?lab=`). Opening another lab, or a file, asks the extension instead.
export const OPEN_LAB_TAB_MESSAGE = "netlab-ui.openLabTab";
export const OPEN_FILE_MESSAGE = "netlab-ui.openFile";

function vscodeParams(): URLSearchParams | null {
  if (typeof window === "undefined" || window.parent === window) return null;
  const params = new URLSearchParams(window.location.search);
  return params.has("vscode") ? params : null;
}

/** The lab this VS Code tab shows, or null (its start page). Undefined outside VS Code. */
export function vscodeTabLab(): string | null | undefined {
  const params = vscodeParams();
  if (!params || params.get("vscodeView") === "explorer") return undefined;
  return params.get("lab");
}

/** In a VS Code tab, any other lab opens in its own tab: true when the extension took it. */
export function redirectOpenLab(ref: { yamlPath?: string | null } | null | undefined): boolean {
  const own = vscodeTabLab();
  const yamlPath = ref?.yamlPath;
  if (own === undefined || !yamlPath || yamlPath === own) return false;
  window.parent.postMessage({ type: OPEN_LAB_TAB_MESSAGE, yamlPath }, "*");
  return true;
}

/** In VS Code, files open in its own editor: true when the extension took it. */
export function redirectOpenFile(input: { endpointId: string; path: string }): boolean {
  if (vscodeTabLab() === undefined || (input.endpointId && input.endpointId !== "local") || !input.path) return false;
  window.parent.postMessage({ type: OPEN_FILE_MESSAGE, path: input.path }, "*");
  return true;
}
