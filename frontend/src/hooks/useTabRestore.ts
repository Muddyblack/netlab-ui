import { useEffect, useRef } from "react";
import type { LabFileEntry } from "../api/client";
import { loadUserState } from "../api/userState";
import { vscodeTabLab } from "../host/vscodeTabs";
import { readLastOpenLabPath, readOpenTabSession, resolveOpenLabTab } from "../lifecycle/persistence";
import type { useTabManager } from "./useTabManager";

export function fallbackTopologyRef(yamlPath: string) {
  const fileName = yamlPath.split("/").pop() ?? "topology";
  return {
    topologyId: yamlPath,
    labName: fileName.replace(/\.(ya?ml)$/i, "") || "Topology",
    yamlPath,
    source: "local"
  };
}

/** What a VS Code editor tab restores: its own lab, or nothing (the start page). Undefined outside a VS Code tab. */
function vscodeTabSession(labFiles: LabFileEntry[]) {
  const tabLab = vscodeTabLab();
  if (tabLab === undefined) return undefined;
  if (!tabLab) return null;
  const ref = labFiles.find((f) => f?.topologyRef?.yamlPath === tabLab)?.topologyRef ?? fallbackTopologyRef(tabLab);
  const tab = resolveOpenLabTab(ref);
  return { tabs: [tab], activeTabId: tab.id };
}

/**
 * Restore the complete previous workspace (labs, file editors, active tab,
 * and unsaved editor buffers) once the backend is ready. Older installs that
 * only persisted a last-open lab retain the previous fallback behavior.
 */
export function useTabRestore({ ready, isExplorerView, labFiles, restoreTabSession }: {
  ready: boolean;
  isExplorerView: boolean;
  labFiles: LabFileEntry[];
  restoreTabSession: ReturnType<typeof useTabManager>["restoreTabSession"];
}) {
  const attemptedRef = useRef(false);
  useEffect(() => {
    if (!ready || attemptedRef.current) return;
    attemptedRef.current = true;
    // The VS Code sidebar shows only the explorer: labs open in the canvas panel.
    if (isExplorerView) return;
    void (async () => {
      // Pinned/recent labs and exercise progress follow the login; fetch them alongside the tabs.
      void loadUserState();
      const requestedLabPath = new URLSearchParams(window.location.search).get("lab");
      // A VS Code tab shows only its own lab (or the start page): other labs have their own tabs.
      const vscodeSession = vscodeTabSession(labFiles);
      if (vscodeSession !== undefined) {
        await restoreTabSession(vscodeSession);
        return;
      }
      if (requestedLabPath) {
        const match = labFiles.find((f) => f?.topologyRef?.yamlPath === requestedLabPath);
        const targetRef = match?.topologyRef ?? fallbackTopologyRef(requestedLabPath);
        const targetTab = resolveOpenLabTab(targetRef);
        const saved = await readOpenTabSession();
        const existingTabs = (saved?.tabs ?? []).filter((t) => t.id !== targetTab.id);
        await restoreTabSession({
          tabs: [...existingTabs, targetTab],
          activeTabId: targetTab.id
        });
        return;
      }
      const saved = await readOpenTabSession();
      if (saved?.tabs.length) {
        await restoreTabSession(saved);
        return;
      }
      const lastPath = readLastOpenLabPath();
      if (!lastPath || labFiles.length === 0) {
        await restoreTabSession(null);
        return;
      }
      const match = labFiles.find((f) => f?.topologyRef?.yamlPath === lastPath);
      await restoreTabSession(
        match?.topologyRef
          ? { tabs: [resolveOpenLabTab(match.topologyRef)], activeTabId: String(match.topologyRef.yamlPath) }
          : null
      );
    })();
  }, [ready, labFiles, restoreTabSession]);
}
