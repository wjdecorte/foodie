"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";
import { fetchPick } from "@/lib/api-client";
import { INITIAL_PICK, pickQuery, pickReducer } from "@/lib/pick-session";

/**
 * One "Pick one for me" session over the list's current filters. `base` is the canonical filter query
 * (pickSortFreeQuery); the ids already shown go out as `exclude`. Changing `base` (any filter) resets the
 * session: exclude set cleared, panel closed, an in-flight request abandoned.
 */
export function usePick(base: string) {
  const [state, dispatch] = useReducer(pickReducer, INITIAL_PICK);
  const abort = useRef<AbortController | null>(null);
  const latest = useRef({ base, shown: state.shown });
  useEffect(() => {
    latest.current = { base, shown: state.shown };
  }, [base, state.shown]);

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
    dispatch({ type: "reset" });
  }, [base]);

  useEffect(() => () => abort.current?.abort(), []);

  return { state, pick: useCallback(() => run(false), [run]), startOver: useCallback(() => run(true), [run]), close };
}
