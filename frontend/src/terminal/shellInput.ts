/**
 * Text a lab guide types into a node's shell. The shell may still have to be
 * opened: its text waits until the shell has printed something (its prompt) and
 * gone quiet, because what is typed before that is lost or lands in a login.
 */

type Send = (bytes: Uint8Array<ArrayBuffer>) => void;

const QUIET_MS = 500;
/** Text for a shell that never came up must not run when it is opened much later. */
const EXPIRES_MS = 60_000;

const ready = new Map<string, Send>();
const waiting = new Map<string, { text: string; at: number }[]>();

const shellKey = (sessionId: string, node: string) => `${sessionId}\n${node}`;

/** Each line entered as if typed: Enter is a carriage return. */
export function typedLines(text: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(`${text.replace(/\n+$/, "").replace(/\r?\n/g, "\r")}\r`);
}

export function typeIntoShell(sessionId: string, node: string, text: string): void {
  const key = shellKey(sessionId, node);
  const send = ready.get(key);
  if (send) send(typedLines(text));
  else waiting.set(key, [...(waiting.get(key) ?? []), { text, at: Date.now() }]);
}

/** One connection of a node's shell. Call `onOutput` whenever it prints and `close` when it ends. */
export function connectShellInput(sessionId: string, node: string, send: Send): { onOutput: () => void; close: () => void } {
  const key = shellKey(sessionId, node);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let open = false;
  return {
    onOutput() {
      if (open) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        open = true;
        ready.set(key, send);
        const queued = waiting.get(key) ?? [];
        waiting.delete(key);
        for (const { text, at } of queued) if (Date.now() - at < EXPIRES_MS) send(typedLines(text));
      }, QUIET_MS);
    },
    close() {
      clearTimeout(timer);
      if (ready.get(key) === send) ready.delete(key);
    },
  };
}
