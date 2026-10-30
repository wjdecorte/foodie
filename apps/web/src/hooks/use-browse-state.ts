"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { browseQueryString, browseStateFromSearchParams, type BrowseState } from "@/lib/filter-url";

/*
 * The browse state lives in the URL.
 *
 * Writes use the native History API (the shallow-routing pattern Next.js documents for the App
 * Router: `pushState`/`replaceState` integrate with its router, no server round trip). Reads use
 * a small external store over `location.search` that is notified synchronously after each write
 * and on `popstate` (back/forward). Next's own `useSearchParams` also follows these writes, but a
 * transition later; controlled inputs (checkboxes, selects, toggle buttons) need the new value in
 * the same tick, so the page reads the location directly instead.
 */

const URL_CHANGE = "ask-kevin:urlchange";

function subscribe(onChange: () => void): () => void {
  window.addEventListener("popstate", onChange);
  window.addEventListener(URL_CHANGE, onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(URL_CHANGE, onChange);
  };
}
const getSnapshot = (): string => window.location.search;
const getServerSnapshot = (): string => "";

/** false while hydrating (the server snapshot has no URL), true once the real URL has been read. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
}

export function useBrowseState() {
  const search = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const state = useMemo(() => browseStateFromSearchParams(new URLSearchParams(search)), [search]);

  const update = useCallback((fn: (current: BrowseState) => BrowseState, mode: "push" | "replace" = "push") => {
    // Read the live URL, not a render closure, so rapid consecutive updates compose.
    const current = browseStateFromSearchParams(new URLSearchParams(window.location.search));
    const qs = browseQueryString(fn(current));
    const target = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    if (target === window.location.pathname + window.location.search) return;
    if (mode === "push") window.history.pushState(null, "", target);
    else window.history.replaceState(null, "", target);
    window.dispatchEvent(new Event(URL_CHANGE));
  }, []);

  return [state, update] as const;
}
