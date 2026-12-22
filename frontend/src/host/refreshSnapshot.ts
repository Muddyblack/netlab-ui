import { refreshTopologySnapshot } from "@containerlab/clab-ui/session";

type CanvasSession = Parameters<typeof refreshTopologySnapshot>[1];

/**
 * Re-request the canvas snapshot from a background trigger (files changed, container state flipped, plugin edit).
 * Such a refresh can be queued for a lab whose session was replaced meanwhile (tab switch, a lab copied and opened):
 * the backend then answers 404 for the old session, which used to surface as an uncaught error. The new session
 * refreshes itself, so that 404 is ignored; anything else is logged.
 */
export async function refreshSnapshotQuietly(session: CanvasSession): Promise<void> {
  try {
    await refreshTopologySnapshot({ externalChange: true }, session);
  } catch (err) {
    if (/\b404\b/.test(err instanceof Error ? err.message : String(err))) return;
    console.warn("Topology refresh failed:", err);
  }
}
