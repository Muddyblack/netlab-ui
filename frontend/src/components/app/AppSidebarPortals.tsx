import { createPortal } from "react-dom";
import { NetlabLinks } from "../../panels/NetlabLinks";
import type { RuntimeSnackbarState } from "../../lifecycle/types";

interface AppSidebarPortalsProps {
  sessionId: string | null;
  netlabLinksPaletteContainer: HTMLElement | null;
  refreshCanvas: () => void;
  addToast: (message: string, severity?: RuntimeSnackbarState["severity"]) => void;
}

/** The netlab links section in place of clab-ui's generic "Networks" palette section (useNetlabLinksPalettePortal). */
export function AppSidebarPortals({ sessionId, netlabLinksPaletteContainer, refreshCanvas, addToast }: AppSidebarPortalsProps) {
  if (!sessionId || !netlabLinksPaletteContainer) return null;
  return createPortal(
    <NetlabLinks sessionId={sessionId} onChanged={refreshCanvas} onToast={addToast} />,
    netlabLinksPaletteContainer
  );
}
