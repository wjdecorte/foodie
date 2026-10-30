"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";
import { fetchPick } from "@/lib/api-client";
import { INITIAL_PICK, pickQuery, pickReducer } from "@/lib/pick-session";

/**
 * One "Pick one for me" session over the list's current filters. `base` is the canonical filter query
 * (pickSortFreeQuery); the ids already shown go out as `exclude`. Changing `base` (any filter) resets the
 * session: exclude set cleared, panel closed, an in-flight request abandoned.
 *
 * Close hides the panel but KEEPS the shown ids: Pick again after Close continues the same session (no
 * repeats). "Start over" (clearing them) is reachable only at exhaustion, or by changing a filter.
 */
export function usePick(base: string) {
  const [state, dispatch] = useReducer(pickReducer, INITIAL_PICK);
  const abort = useRef<AbortController | null>(null);
  const latest = useRef({ base, shown: state.shown });
  const open = useRef(false);
  const resetWhileOpen = useRef(false);
  useEffect(() => {
    latest.current = { base, shown: state.shown };
    open.current = state.phase !== "idle";
  }, [base, state.shown, state.phase]);

  const run = useCallback((fromStart: boolean) => {
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    dispatch({ type: fromStart ? "startOver" : "start" });
    const exclude = fromStart ? [] : latest.current.shown;
    fetchPick(pickQuery(latest.current.base, exclude), ac.signal).then(
      (r) => {
        if (ac.signal.aborted) return;
        if (r.item) dispatch({ type: "result", view: r.item });
        else dispatch({ type: "none", searchedAll: r.searchedAll });
      },
      () => {
        if (!ac.signal.aborted) dispatch({ type: "error" });
      },
    );
  }, []);

  const close = useCallback(() => {
    abort.current?.abort();
    dispatch({ type: "close" });
  }, []);

  // Any filter change: a new session.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    abort.current?.abort();
    if (open.current) resetWhileOpen.current = true;
    dispatch({ type: "reset" });
  }, [base]);

  /** True once after a filter change closed an open panel (the caller then rescues focus). */
  const consumeReset = useCallback(() => {
    const was = resetWhileOpen.current;
    resetWhileOpen.current = false;
    return was;
  }, []);

  useEffect(() => () => abort.current?.abort(), []);

  return { state, consumeReset, pick: useCallback(() => run(false), [run]), startOver: useCallback(() => run(true), [run]), close };
}
