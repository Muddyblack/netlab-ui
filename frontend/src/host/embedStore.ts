import { useSyncExternalStore } from "react";

/** Whether the "Embed in a web page" dialog of the open lab is shown. */
let shown = false;
const listeners = new Set<() => void>();

export function showEmbedDialog(next: boolean): void {
  shown = next;
  for (const listener of listeners) listener();
}

export function useEmbedDialogShown(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => shown,
  );
}
