// Lab actions that end in a toast, a download or a document: graph, inspect, fcli, saved configs, Edgeshark.
import { api } from "../api/client";
import { inVscode, openVscodeDocument } from "../host/vscodeWindow";
import type { RuntimeSnackbarState } from "../lifecycle/types";

export type Toast = (message: string, severity?: RuntimeSnackbarState["severity"]) => void;

export async function openLabGraphPopup(sid: string, layout: "interactive" | "horizontal" | "vertical", addToast: Toast) {
  const popup = inVscode() ? null : window.open("", "_blank");
  try {
    const result = await api.labGraph(sid, layout);
    if (result.code !== 0) throw new Error(result.stderr || result.stdout || `netlab graph exited ${result.code}`);
    if (openVscodeDocument("netlab-graph.svg", result.stdout)) return;
    const blobUrl = URL.createObjectURL(new Blob([result.stdout], { type: "image/svg+xml" }));
    if (popup) popup.location.href = blobUrl;
    else window.open(blobUrl, "_blank");
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
  } catch (err) {
    popup?.close();
    addToast(`Could not create graph: ${err instanceof Error ? err.message : String(err)}`, "error");
  }
}

// Real draw.io/mxGraph XML (containerlab --drawio, via clab-io-draw) - unlike
// the SVG graph above, browsers can't render this inline, so it downloads as
// a .drawio file for opening in the draw.io app instead.
export async function exportDrawioDownload(sid: string, layout: "horizontal" | "vertical", addToast: Toast) {
  try {
    const result = await api.labGraphDrawio(sid, layout);
    if (result.code !== 0) throw new Error(result.stderr || result.stdout || `containerlab graph --drawio exited ${result.code}`);
    const blobUrl = URL.createObjectURL(new Blob([result.stdout], { type: "application/xml" }));
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = "topology.drawio";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
    addToast("Downloaded topology.drawio", "success");
  } catch (err) {
    addToast(`Could not export draw.io diagram: ${err instanceof Error ? err.message : String(err)}`, "error");
  }
}

export type InspectOutputState = { loading: boolean; output: string | null; error: string | null } | null;

export async function inspectLabAndSet(sid: string, setInspectOutput: (value: InspectOutputState) => void) {
  setInspectOutput({ loading: true, output: null, error: null });
  try {
    const result = await api.labInspect(sid);
    if (result.code !== 0) throw new Error(result.stderr || result.stdout || `netlab inspect exited ${result.code}`);
    setInspectOutput({ loading: false, output: result.stdout, error: null });
  } catch (err) {
    setInspectOutput({ loading: false, output: null, error: err instanceof Error ? err.message : String(err) });
  }
}

export async function runFcliPopup(sid: string, command: string, addToast: Toast) {
  const popup = inVscode() ? null : window.open("", "_blank");
  try {
    const result = await api.labFcli(sid, command);
    if (result.code !== 0) throw new Error(result.stderr || result.stdout || `fcli exited ${result.code}`);
    if (openVscodeDocument(`fcli-${command}.txt`, result.stdout)) return;
    const blobUrl = URL.createObjectURL(new Blob([result.stdout], { type: "text/plain;charset=utf-8" }));
    if (popup) popup.location.href = blobUrl;
    else window.open(blobUrl, "_blank");
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
  } catch (err) {
    popup?.close();
    addToast(`Could not run fcli ${command}: ${err instanceof Error ? err.message : String(err)}`, "error");
  }
}

export function installEdgesharkAction(addToast: Toast) {
  addToast("Installing Edgeshark on the docker host — first install pulls images and can take a few minutes…", "info");
  api.installEdgeshark().then(
    () => addToast("Edgeshark is installed and running — packet capture is ready", "success"),
    (err) => addToast(`Edgeshark install failed: ${err instanceof Error ? err.message : String(err)}`, "error")
  );
}

export function uninstallEdgesharkAction(addToast: Toast) {
  api.uninstallEdgeshark().then(
    () => addToast("Edgeshark removed", "success"),
    (err) => addToast(`Edgeshark uninstall failed: ${err instanceof Error ? err.message : String(err)}`, "error")
  );
}

export function killAllWiresharkVncAction(addToast: Toast) {
  api.killAllWiresharkVnc().then(
    (result) => addToast(result.message, "success"),
    (err) => addToast(`Could not remove Wireshark containers: ${err instanceof Error ? err.message : String(err)}`, "error")
  );
}

export async function saveLabConfigs(sid: string, addToast: Toast) {
  addToast("Saving device configs…", "info");
  try {
    const res = await api.labSave(sid);
    if (res.code !== 0) addToast(`Save configs failed — ${res.stderr || res.stdout || `exit ${res.code}`}`, "error");
    else addToast("Device configs saved as startup config", "success");
  } catch (err) {
    addToast(`Save configs failed — ${String(err)}`, "error");
  }
}

export async function exportClabTarball(sid: string, addToast: Toast) {
  addToast("Collecting the devices' configs for the tarball…", "info");
  try {
    const { blob, filename } = await api.downloadClabTarball(sid);
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    addToast(`${filename} downloaded — run it with containerlab deploy -t clab.config.yml`, "success");
  } catch (err) {
    addToast(`Tarball export failed: ${err instanceof Error ? err.message : String(err)}`, "error");
  }
}
