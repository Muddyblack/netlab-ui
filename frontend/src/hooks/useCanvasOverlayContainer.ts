import { useEffect, useState, type RefObject } from "react";

/**
 * The element canvas overlays (lenses, proposal ghosts, sketch, docks, web tabs) are portalled into.
 *
 * They need a positioned box that both covers the editor area below the header and contains the React Flow canvas,
 * because they measure and dim its nodes and edges. clab-ui's App exposes slots but no ref to that area, and every
 * box the shell owns either holds the header and explorer too or does not contain the canvas. So this is the one
 * place that reads clab-ui's DOM: a single lookup of its editor region, scoped to the shell's own wrapper around the
 * App and re-run if clab-ui remounts it. If a future clab-ui renames it the overlays simply do not mount.
 * Upstream ask: an `overlay` slot (or a ref) for the editor region.
 */
const EDITOR_SELECTOR = '[data-testid="topoviewer-editor"]';

export function useCanvasOverlayContainer(scopeRef: RefObject<HTMLElement | null>): HTMLElement | null {
  const [container, setContainer] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const scope = scopeRef.current;
    if (!scope) return undefined;
    const find = () => {
      const next = scope.querySelector<HTMLElement>(EDITOR_SELECTOR);
      setContainer((current) => (current === next ? current : next));
    };
    find();
    // Only direct structural changes matter: watch child lists, not attributes or text.
    const observer = new MutationObserver(() => {
      setContainer((current) => {
        if (current?.isConnected) return current;
        return scope.querySelector<HTMLElement>(EDITOR_SELECTOR);
      });
    });
    observer.observe(scope, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [scopeRef]);

  return container;
}
