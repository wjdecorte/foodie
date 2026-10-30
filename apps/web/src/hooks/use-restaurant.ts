"use client";

import { useCallback, useEffect, useState } from "react";
import type { DetailResponse } from "@askkevin/api";
import { ApiError, fetchRestaurant } from "@/lib/api-client";

export type RestaurantState =
  | { status: "loading" }
  | { status: "ready"; data: DetailResponse }
  /** The API said 404: unknown, malformed or non-candidate id. */
  | { status: "not-found" }
  /** Network failure, 5xx or an unexpected body. */
  | { status: "error" };

/** Fetches `GET /api/restaurants/:id`, aborting on unmount or id change. `retry` reloads after an error. */
export function useRestaurant(id: string) {
  const [state, setState] = useState<RestaurantState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const ac = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a new id (or a retry) starts a new load
    setState({ status: "loading" });
    // Next tick: React's dev double-invoke (setup, cleanup, setup) then sends one request.
    const timer = setTimeout(() => {
      fetchRestaurant(id, ac.signal).then(
        (data) => {
          if (!ac.signal.aborted) setState({ status: "ready", data });
        },
        (err: unknown) => {
          if (ac.signal.aborted) return;
          setState(err instanceof ApiError && err.status === 404 ? { status: "not-found" } : { status: "error" });
        },
      );
    }, 0);
    return () => {
      clearTimeout(timer);
      ac.abort();
    };
  }, [id, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { state, retry };
}
