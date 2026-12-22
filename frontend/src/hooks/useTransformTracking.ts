import { useCallback, useRef, useState, type RefObject } from "react";
import type { TopologySnapshot } from "@containerlab/clab-ui/session";
import type { NetlabProjection } from "../api/client";
import type { Toast } from "../app/labActions";

// Slow on purpose: each poll loads and redraws the whole lab, which takes seconds for a big one.
const TRANSFORM_POLL_MS = 5000;
const TRANSFORM_POLL_CAP_MS = 30_000;
const TRANSFORM_POLL_ATTEMPTS = 8;

// netlab reports transform failures as a block: a generic header, one line per
// offending node/link, then a "Fatal error" trailer. A toast only has room for
// one line, so skip the header/trailer noise and lead with the first line that
// actually names a cause, counting the rest so nothing looks hidden.
function firstLine(error: string): string {
  const lines = error
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => !/^errors? encountered\b/i.test(line) && !/^fatal error in netlab\b/i.test(line));
  if (lines.length === 0) return error.trim().split("\n")[0] ?? "";
  return lines.length > 1 ? `${lines[0]} (+${lines.length - 1} more)` : lines[0];
}

/**
 * Background netlab transform tracking.
 *
 * A snapshot arrives immediately while `netlab create` warms the projection
 * cache in the background (`projection.pending`). The backend already blends
 * that interim snapshot over the last real projection, so the canvas is
 * correct the whole time — all that's left here is to pick the finished
 * projection up. `onTransformDone` (a backend push event) is the primary
 * signal; the timer below is only a backstop for a dropped SSE stream, so it
 * backs off instead of hammering a fixed interval, and gives up rather than
 * re-requesting forever if `projection.pending` never clears.
 *
 * Progress is shown as a quiet inline pill (see TransformIndicator), not as
 * toasts — this state recurs on every edit, so a notification per transform
 * was pure noise. Toasts are kept for failures only, which are the one
 * outcome the user has to act on. `reportedError` dedupes those: the snapshot
 * is re-requested on every canvas interaction and keeps reporting the same
 * failure until the YAML is edited, which would otherwise bury the screen in
 * identical toasts.
 */
export function useTransformTracking({ refreshCanvasRef, addToast }: { refreshCanvasRef: RefObject<() => void>; addToast: Toast }) {
  const [transformRunning, setTransformRunning] = useState(false);
  const transformPollRef = useRef<{ timer: ReturnType<typeof setTimeout> | null; pending: boolean; attempts: number; reportedError: string | null }>({ timer: null, pending: false, attempts: 0, reportedError: null });

  const clearTransformPoll = useCallback(() => {
    const state = transformPollRef.current;
    if (state.timer) clearTimeout(state.timer);
    state.timer = null;
    state.pending = false;
    state.attempts = 0;
    setTransformRunning(false);
  }, []);

  // netlab-specific field the backend adds to its snapshot response — not part
  // of clab-ui's own TopologySnapshot type. `source` says what the nodes/edges
  // actually are ("clab" is the real transform; the *-preview values say why
  // they are only an approximation).
  const handleTransformPending = (snap: TopologySnapshot & { projection?: NetlabProjection }) => {
    const state = transformPollRef.current;
    if (snap?.projection?.pending) {
      state.pending = true;
      setTransformRunning(true);
      if (!state.timer) {
        if (state.attempts >= TRANSFORM_POLL_ATTEMPTS) {
          clearTransformPoll();
          addToast("netlab is taking unusually long to transform this topology — reload to retry.", "error");
          return;
        }
        const delay = Math.min(TRANSFORM_POLL_MS * 2 ** state.attempts, TRANSFORM_POLL_CAP_MS);
        state.attempts += 1;
        state.timer = setTimeout(() => {
          state.timer = null;
          refreshCanvasRef.current();
        }, delay);
      }
      return;
    }
    clearTransformPoll();
    // A failed transform also clears `pending`, so the error is what tells the
    // user the canvas is showing an approximate preview rather than the real
    // transform.
    const error = snap?.projection?.error ?? null;
    if (error) {
      if (state.reportedError !== error) {
        state.reportedError = error;
        addToast(`netlab could not transform this topology — the canvas is showing an approximate preview. ${firstLine(error)}`, "error");
      }
      return;
    }
    state.reportedError = null;
  };

  // Backend push: a `netlab create` finished somewhere. Only refresh if this
  // canvas is actually waiting on one — the event carries no session identity,
  // and refreshing on an unrelated lab's transform would be wasted work.
  const handleTransformDone = () => {
    const state = transformPollRef.current;
    if (!state.pending) return;
    if (state.timer) clearTimeout(state.timer);
    state.timer = null;
    refreshCanvasRef.current();
  };

  return { transformRunning, handleTransformPending, handleTransformDone };
}
