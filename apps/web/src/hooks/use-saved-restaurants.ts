"use client";

import { useCallback, useEffect, useState } from "react";
import type { RestaurantView } from "@askkevin/core";
import { fetchRestaurantsByIds } from "@/lib/api-client";

export type SavedState =
  | { status: "loading" }
  | { status: "error" }
  | {
      status: "ready";
      /** The saved restaurants, in the order of `ids`. */
      views: RestaurantView[];
      /** Saved ids the API no longer lists as candidates. */
      unavailable: string[];
    };

interface Known {
  views: ReadonlyMap<string, RestaurantView>;
  gone: ReadonlySet<string>;
}
const NOTHING: Known = { views: new Map(), gone: new Set() };

/**
 * Resolves the saved ids to restaurants through GET /api/restaurants/by-ids. Views are kept by id, so
 * moving or removing a row (a new id order) needs no request; only ids not seen before are fetched. An id the
 * API does not return is "unavailable" (dropped from the display, counted, removable in one action).
 */
export function useSavedRestaurants(ids: readonly string[], enabled: boolean) {
  const [known, setKnown] = useState<Known>(NOTHING);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState<{ attempt: number; key: string } | null>(null);

  const need = ids.filter((id) => !known.views.has(id) && !known.gone.has(id));
  const needKey = need.join(",");

  useEffect(() => {
    if (!enabled || needKey === "") return;
    const wanted = needKey.split(",");
    const ac = new AbortController();
    // Next tick: the dev double-invoke (setup, cleanup, setup) then sends one request.
    const timer = setTimeout(() => {
      fetchRestaurantsByIds(wanted, ac.signal).then(
        (views) => {
          if (ac.signal.aborted) return;
          setKnown((k) => {
            const nextViews = new Map(k.views);
            for (const v of views) nextViews.set(v.establishment.id, v);
            const nextGone = new Set(k.gone);
            for (const id of wanted) if (!nextViews.has(id)) nextGone.add(id);
            return { views: nextViews, gone: nextGone };
          });
        },
        () => {
          if (!ac.signal.aborted) setFailed({ attempt, key: needKey });
        },
      );
    }, 0);
    return () => {
      clearTimeout(timer);
      ac.abort();
    };
  }, [needKey, enabled, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  let state: SavedState;
  if (!enabled) state = { status: "loading" };
  else if (need.length > 0) state = failed?.attempt === attempt && failed.key === needKey ? { status: "error" } : { status: "loading" };
  else {
    state = {
      status: "ready",
      views: ids.flatMap((id) => known.views.get(id) ?? []),
      unavailable: ids.filter((id) => known.gone.has(id)),
    };
  }
  return { state, retry };
}
