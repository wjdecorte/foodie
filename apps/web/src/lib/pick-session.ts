import type { RestaurantView } from "@askkevin/core";
import { DEFAULT_SORT, apiQueryString, type BrowseState } from "./filter-url";

/*
 * One "Pick one for me" session: the panel's phase plus the ids already shown (sent to the API as
 * `exclude`, so a re-roll never repeats). Changing any filter resets the session.
 */
export type PickState =
  | { phase: "idle"; shown: string[] }
  | { phase: "loading"; shown: string[] }
  | { phase: "result"; shown: string[]; view: RestaurantView }
  /** Every candidate was evaluated and none matches the filters. */
  | { phase: "nomatch"; shown: string[] }
  /** Matches exist but all were already shown. */
  | { phase: "exhausted"; shown: string[] }
  /** The scan cap stopped the search; trying again may find one. */
  | { phase: "unsure"; shown: string[] }
  | { phase: "error"; shown: string[] };

export type PickAction =
  | { type: "start" } // open / Not this one / Try again / Retry
  | { type: "result"; view: RestaurantView }
  | { type: "none"; searchedAll: boolean }
  | { type: "error" }
  | { type: "close" }
  | { type: "startOver" }
  | { type: "reset" };

export const INITIAL_PICK: PickState = { phase: "idle", shown: [] };

export function pickReducer(s: PickState, a: PickAction): PickState {
  switch (a.type) {
    case "start":
      return { phase: "loading", shown: s.shown };
    case "result": {
      const id = a.view.establishment.id;
      return { phase: "result", view: a.view, shown: s.shown.includes(id) ? s.shown : [...s.shown, id] };
    }
    case "none":
      if (!a.searchedAll) return { phase: "unsure", shown: s.shown };
      return { phase: s.shown.length > 0 ? "exhausted" : "nomatch", shown: s.shown };
    case "error":
      return { phase: "error", shown: s.shown };
    case "close":
      return { phase: "idle", shown: s.shown };
    case "startOver":
      return { phase: "loading", shown: [] };
    case "reset":
      return INITIAL_PICK;
  }
}

/** The list's canonical filter query (near-me merged exactly as for the list), without sort: sort cannot change a pick. */
export function pickSortFreeQuery(state: BrowseState, coords: { lat: number; lng: number } | null): string {
  return apiQueryString({ ...state, sort: DEFAULT_SORT }, coords);
}

export function pickQuery(base: string, exclude: readonly string[]): string {
  if (exclude.length === 0) return base;
  const p = new URLSearchParams(base);
  p.set("exclude", exclude.join(","));
  return p.toString();
}
