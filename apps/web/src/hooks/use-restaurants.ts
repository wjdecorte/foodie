"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RestaurantView } from "@askkevin/core";
import { fetchRestaurants } from "@/lib/api-client";

/** How many extra pages are fetched automatically when a page comes back empty but `mayHaveMore`. */
export const AUTO_CONTINUE_CAP = 3;

export type RestaurantsState =
  | { status: "loading"; searching: boolean }
  | { status: "error" }
  | {
      status: "ready";
      items: RestaurantView[];
      nextCursor: string | null;
      /** The last page fetched was empty although the API says more may exist (scan budget ran out). */
      stalled: boolean;
      /** "Google ratings unavailable" was reported for at least one page. */
      ratingsSkipped: boolean;
      loadingMore: boolean;
      moreFailed: boolean;
    };

const withCursor = (query: string, cursor: string | null): string => {
  if (!cursor) return query;
  const p = new URLSearchParams(query);
  p.set("cursor", cursor);
  return p.toString();
};

function merge(prior: RestaurantView[], next: RestaurantView[]): RestaurantView[] {
  const seen = new Set(prior.map((v) => v.establishment.id));
  return [...prior, ...next.filter((v) => !seen.has(v.establishment.id))];
}

/**
 * Fetches `/api/restaurants?<query>` (the canonical query, without cursor), aborting the previous
 * request when the query changes. Exposes Load more / Keep searching and Retry.
 */
export function useRestaurants(query: string, enabled = true) {
  const [state, setState] = useState<RestaurantsState>({ status: "loading", searching: false });
  const [attempt, setAttempt] = useState(0);
  const loadMoreAbort = useRef<AbortController | null>(null);
  const latest = useRef<{ query: string; state: RestaurantsState }>({ query, state });
  latest.current = { query, state };

  /** Fetches pages from `cursor`, continuing automatically through empty-but-maybe-more pages. */
  const run = useCallback(
    async (
      q: string,
      startCursor: string | null,
      prior: RestaurantView[],
      priorSkipped: boolean,
      signal: AbortSignal,
      onSearching: () => void,
    ) => {
      let items = prior;
      let skipped = priorSkipped;
      let cursor = startCursor;
      let budget = AUTO_CONTINUE_CAP;
      for (;;) {
        const page = await fetchRestaurants(withCursor(q, cursor), signal);
        items = merge(items, page.items);
        skipped = skipped || page.ratingFilterSkipped.includes("google");
        cursor = page.nextCursor;
        const empty = page.items.length === 0;
        if (empty && page.mayHaveMore && cursor && budget > 0) {
          budget--;
          onSearching();
          continue;
        }
        return { items, nextCursor: cursor, stalled: empty && page.mayHaveMore && cursor !== null, ratingsSkipped: skipped };
      }
    },
    [],
  );

  useEffect(() => {
    if (!enabled) return;
    const ac = new AbortController();
    loadMoreAbort.current?.abort();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a new query starts a new load
    setState({ status: "loading", searching: false });
    // Start on the next tick: React's dev double-invoke (setup, cleanup, setup) then sends one
    // request, not an aborted one plus a real one.
    const timer = setTimeout(() => {
      run(query, null, [], false, ac.signal, () => setState({ status: "loading", searching: true })).then(
        (r) => {
          if (!ac.signal.aborted) setState({ status: "ready", ...r, loadingMore: false, moreFailed: false });
        },
        () => {
          if (!ac.signal.aborted) setState({ status: "error" });
        },
      );
    }, 0);
    return () => {
      clearTimeout(timer);
      ac.abort();
    };
  }, [query, attempt, run, enabled]);

  const loadMore = useCallback(() => {
    const { query: q, state: s } = latest.current;
    if (s.status !== "ready" || !s.nextCursor || s.loadingMore) return;
    const ac = new AbortController();
    loadMoreAbort.current = ac;
    setState({ ...s, loadingMore: true, moreFailed: false });
    run(q, s.nextCursor, s.items, s.ratingsSkipped, ac.signal, () => undefined).then(
      (r) => {
        if (!ac.signal.aborted) setState({ status: "ready", ...r, loadingMore: false, moreFailed: false });
      },
      () => {
        if (!ac.signal.aborted) setState({ ...s, loadingMore: false, moreFailed: true });
      },
    );
  }, [run]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  return { state, loadMore, retry };
}
