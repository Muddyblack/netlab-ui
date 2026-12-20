// The VS Code sidebar runs this app a second time, showing only clab-ui's
// explorer (`?vscodeView=explorer`). Its actions run in the canvas panel: the
// sidebar posts each explorer callback to the extension, which hands it to the
// canvas, which runs its own callback.
import type { TopologyRef } from "@containerlab/clab-ui/session";

import type { ExplorerActionCallbacks } from "../hooks/useExplorerController";

export const EXPLORER_ACTION_MESSAGE = "netlab-ui.explorerAction";
/** Tells the sidebar this UI knows explorer-only mode (an older one shows the whole app there). */
export const EXPLORER_READY_MESSAGE = "netlab-ui.explorerReady";

/** Sessions belong to one app instance. The sidebar passes the lab instead, and the canvas opens its own session. */
const FORWARDED_SESSION_PREFIX = "netlab-ui-lab:";

/** Run locally in the sidebar: they return a value, or only show something there. */
const LOCAL_CALLBACKS = new Set<keyof ExplorerActionCallbacks>(["getOrCreateSession", "addToast"]);

export function isVscodeExplorerView(): boolean {
  if (typeof window === "undefined" || window.parent === window) return false;
  return new URLSearchParams(window.location.search).get("vscodeView") === "explorer";
}

export interface ExplorerActionMessage {
  type: typeof EXPLORER_ACTION_MESSAGE;
  name: string;
  args: unknown[];
}

function isActionName(callbacks: ExplorerActionCallbacks, name: unknown): name is keyof ExplorerActionCallbacks {
  return typeof name === "string" && Object.prototype.hasOwnProperty.call(callbacks, name) && !LOCAL_CALLBACKS.has(name as keyof ExplorerActionCallbacks);
}

/** The sidebar's callbacks: each posts the call to the extension instead of running it. */
export function forwardExplorerCallbacks(
  local: ExplorerActionCallbacks,
  post: (message: ExplorerActionMessage) => void = (message) => window.parent.postMessage(message, "*")
): ExplorerActionCallbacks {
  const forwarded = { ...local };
  for (const name of Object.keys(local) as (keyof ExplorerActionCallbacks)[]) {
    if (LOCAL_CALLBACKS.has(name)) continue;
    (forwarded as Record<string, unknown>)[name] = (...args: unknown[]) => {
      post({ type: EXPLORER_ACTION_MESSAGE, name, args: JSON.parse(JSON.stringify(args ?? [])) as unknown[] });
    };
  }
  forwarded.getOrCreateSession = async (ref: TopologyRef) => FORWARDED_SESSION_PREFIX + JSON.stringify(ref);
  return forwarded;
}

/** The canvas side: run a forwarded call with this app's own sessions. Unknown names are ignored. */
export async function runForwardedExplorerAction(callbacks: ExplorerActionCallbacks, message: unknown): Promise<boolean> {
  const data = message as Partial<ExplorerActionMessage> | null;
  if (data?.type !== EXPLORER_ACTION_MESSAGE || !isActionName(callbacks, data.name) || !Array.isArray(data.args)) return false;
  const args = await Promise.all(
    data.args.map(async (arg) => {
      if (typeof arg !== "string" || !arg.startsWith(FORWARDED_SESSION_PREFIX)) return arg;
      try {
        return await callbacks.getOrCreateSession(JSON.parse(arg.slice(FORWARDED_SESSION_PREFIX.length)) as TopologyRef);
      } catch {
        return null;
      }
    })
  );
  // A lab action whose lab could not be opened has nothing to act on.
  if (data.args.some((arg, i) => typeof arg === "string" && arg.startsWith(FORWARDED_SESSION_PREFIX) && !args[i])) return false;
  await (callbacks[data.name] as (...a: unknown[]) => unknown)(...args);
  return true;
}
