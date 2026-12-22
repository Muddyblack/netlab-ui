import { useEffect, useRef } from "react";
import { useTopoViewerStore } from "@containerlab/clab-ui";
import { PANEL_TAB_LABELS, tabLabel } from "../app/panelTabLabels";
import { openRightPanel } from "./useAutoOpenComposerTab";

// Persist and restore clab-ui's right-hand panel tab (Nodes / Annotations /
// Lenses / Groups / Plugins / Workers / Composer / AI agents) across reloads.
//
// Tabs are recognised by their label: clab-ui's own (below) plus the ones this
// app adds, which come from PANEL_TAB_LABELS so they cannot drift apart. A tab
// that is not recognised is not merely un-remembered: the observer restores the
// saved tab whenever the selection changes, so clicking it snaps straight back.
//
// clab-ui owns that active tab in internal component state and exposes no prop
// or callback for it, so there is no React seam to hook. We bridge it at the DOM
// level instead: remember the last panel tab the user clicked, and re-select it
// once the panel has mounted. Everything here is defensive — if the markup ever
// changes and the tabs aren't found, it simply does nothing.

const STORAGE_KEY = "netlab-right-panel-tab";
// A lab with a guide opens on it, whatever tab is remembered. "Guide" itself is
// never remembered: the next lab may have none.
const GUIDE_TAB = "guide";
const PANEL_TAB_LABEL_SET = new Set([
  // clab-ui's own tabs
  GUIDE_TAB,
  "nodes",
  "annotations",
  "yaml",
  "annotation json",
  "json",
  ...Object.values(PANEL_TAB_LABELS).map((label) => label.toLowerCase()),
]);

function isPanelTab(element: Element | null): boolean {
  if (!PANEL_TAB_LABEL_SET.has(tabLabel(element).toLowerCase())) return false;
  // clab-ui's palette lives in the main canvas chrome, never inside a modal.
  // Settings (and any other dialog) can have its own unrelated tab strip
  // that happens to share a label (e.g. "Assistant") — without this guard
  // the MutationObserver below mistakes it for the palette tab and force-
  // reselects it, fighting the user's clicks inside that dialog.
  return element?.closest('[role="dialog"]') == null;
}

function panelTabs(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="tab"]')).filter(isPanelTab);
}

// "Edit" and "Info" are clab-ui's transient, selection-driven tabs (opened by
// clicking a node/link or its "Info" context-menu action) — never one of the
// remembered PANEL_TAB_LABELS. Guard both the same way.
const TRANSIENT_TAB_LABELS = new Set(["edit", "info"]);

function editTabIsActive(): boolean {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="tab"][aria-selected="true"]'))
    .some((tab) => TRANSIENT_TAB_LABELS.has(tabLabel(tab).toLowerCase()));
}

function clickPanelTab(label: string): boolean {
  const tab = panelTabs().find((element) => tabLabel(element).toLowerCase() === label.toLowerCase());
  tab?.click();
  return Boolean(tab);
}

/** Select a right-hand panel tab by label (e.g. "Lenses"), unfolding the panel first: its tabs only exist while it is open. */
export function openPanelTab(label: string): void {
  openRightPanel();
  if (clickPanelTab(label)) return;
  let tries = 20;
  const timer = window.setInterval(() => {
    tries -= 1;
    if (clickPanelTab(label) || tries <= 0) window.clearInterval(timer);
  }, 100);
}

export function useRightPanelTabMemory(sessionId: string | null): void {
  /** The tab picked in the open lab, which wins over its guide. */
  const picked = useRef<{ sessionId: string | null; label: string } | null>(null);
  const session = useRef(sessionId);
  session.current = sessionId;
  const guideFile = useTopoViewerStore((state) => state.guide?.fileName);
  const guideShown = useRef<string | null>(null);
  // The panel starts folded, which would hide the guide a lab came with. On a phone it would cover the lab.
  useEffect(() => {
    if (!sessionId || !guideFile || guideShown.current === sessionId) return;
    guideShown.current = sessionId;
    if (window.matchMedia("(min-width: 900px)").matches) openRightPanel();
  }, [sessionId, guideFile]);

  useEffect(() => {
    let restoreQueued = false;
    let restoring = false;

    const restore = (): void => {
      // Selecting a canvas node/link (or its "Info" context-menu action)
      // intentionally opens clab-ui's transient Edit or Info tab. Never
      // replace that explicit selection with the last remembered palette tab.
      if (editTabIsActive()) return;
      const tabs = panelTabs();
      if (tabs.length === 0) return;
      let saved: string | null = null;
      try { saved = window.localStorage.getItem(STORAGE_KEY); } catch { saved = null; }
      if (picked.current?.sessionId === session.current) saved = picked.current.label;
      else if (useTopoViewerStore.getState().guide) saved = GUIDE_TAB;
      if (saved) {
        const target = tabs.find((tab) => tabLabel(tab).toLowerCase() === saved.toLowerCase());
        if (target && target.getAttribute("aria-selected") !== "true") {
          restoring = true;
          target.click();
          restoring = false;
        }
      }
    };

    const queueRestore = () => {
      if (restoreQueued) return;
      restoreQueued = true;
      window.requestAnimationFrame(() => {
        restoreQueued = false;
        restore();
      });
    };

    // Keep watching because clab-ui mounts the panel asynchronously. The
    // active Edit-tab guard above ensures node editing wins over restoration.
    const observer = new MutationObserver(queueRestore);
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ["aria-selected"],
      childList: true,
      subtree: true,
    });
    queueRestore();

    const onClick = (event: MouseEvent) => {
      const tab = (event.target as HTMLElement | null)?.closest?.('[role="tab"]') ?? null;
      // `restore` clicks tabs too, but that is no choice.
      if (!restoring && isPanelTab(tab)) picked.current = { sessionId: session.current, label: tabLabel(tab) };
      if (isPanelTab(tab) && tabLabel(tab).toLowerCase() !== GUIDE_TAB) {
        try { window.localStorage.setItem(STORAGE_KEY, tabLabel(tab)); } catch { /* ignore persistence */ }
      }
    };
    document.addEventListener("click", onClick, true);

    return () => {
      observer.disconnect();
      document.removeEventListener("click", onClick, true);
    };
  }, []);
}
