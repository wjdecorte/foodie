import type { Area, Filters, Grade, PriceTier, SortKey } from "@askkevin/core";

/*
 * URL <-> Filters. The browse page keeps all of its state in the query string, using the
 * query-string contract of GET /api/restaurants (see packages/api/src/schemas.ts), so the same
 * canonical string drives the URL and the API request.
 *
 * Canonical form: fixed key order, empty arrays/undefined omitted, default sort omitted.
 * Parsing is total: invalid or unknown params are dropped, never thrown.
 *
 * Privacy: the browser URL never carries coordinates. "Near me" is `nearme=<radiusMi>` in the URL;
 * the coordinates live in memory and are merged into `near` only when building the API request.
 */

export const AREAS: readonly Area[] = ["cherokee", "forsyth", "cobb", "north-fulton", "dunwoody"];
const GRADES: readonly Grade[] = ["A", "B", "C", "F"];
const SORTS: readonly SortKey[] = ["best", "health", "rating", "distance", "price"];
export const DEFAULT_SORT: SortKey = "best";

/** Mirrors the API's number syntax (no exponents, no hex, no blanks). */
const NUM_RE = /^[+-]?(\d+\.?\d*|\.\d+)$/;
const INT_RE = /^[+-]?\d+$/;

const num = (s: string | undefined): number | undefined => {
  if (s === undefined) return undefined;
  const t = s.trim();
  return NUM_RE.test(t) ? Number(t) : undefined;
};
const int = (s: string | undefined): number | undefined => {
  if (s === undefined) return undefined;
  const t = s.trim();
  return INT_RE.test(t) ? Number(t) : undefined;
};
const bool = (s: string | undefined): boolean | undefined => {
  const t = s?.trim().toLowerCase();
  return t === "true" ? true : t === "false" ? false : undefined;
};
const parts = (s: string | null): string[] =>
  (s ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
const within = (n: number | undefined, min: number, max: number): n is number =>
  n !== undefined && n >= min && n <= max;

/** Numbers are written without exponents so the API's parser accepts them. */
function fmt(n: number): string {
  const s = String(n);
  return /e/i.test(s) ? n.toFixed(6).replace(/\.?0+$/, "") : s;
}

/** Coordinates are rounded to 2 decimals (about 1 km) before they leave the device. */
export function roundCoord(n: number): number {
  return Math.round(n * 100) / 100;
}

export function filtersToSearchParams(f: Filters): URLSearchParams {
  const p = new URLSearchParams();
  if (f.areas && f.areas.length > 0) p.set("areas", f.areas.join(","));
  if (f.city !== undefined && f.city.trim() !== "") p.set("city", f.city.trim());
  if (f.near) p.set("near", [f.near.lat, f.near.lng, f.near.radiusMi].map(fmt).join(","));
  if (f.bounds) p.set("bounds", [f.bounds.n, f.bounds.s, f.bounds.e, f.bounds.w].map(fmt).join(","));
  if (f.cuisines && f.cuisines.length > 0) p.set("cuisines", f.cuisines.join(","));
  if (f.priceMin !== undefined) p.set("priceMin", String(f.priceMin));
  if (f.priceMax !== undefined) p.set("priceMax", String(f.priceMax));
  if (f.includeUnknownPrice !== undefined) p.set("includeUnknownPrice", String(f.includeUnknownPrice));
  if (f.minGoogle !== undefined) p.set("minGoogle", fmt(f.minGoogle));
  if (f.minReviews !== undefined) p.set("minReviews", String(f.minReviews));
  if (f.minHealth !== undefined) p.set("minHealth", fmt(f.minHealth));
  if (f.minGrade !== undefined) p.set("minGrade", f.minGrade);
  if (f.includeNoInspection !== undefined) p.set("includeNoInspection", String(f.includeNoInspection));
  return p;
}

export function searchParamsToFilters(p: URLSearchParams): Filters {
  const f: Filters = {};

  const areas = parts(p.get("areas"))
    .map((a) => a.toLowerCase())
    .filter((a): a is Area => (AREAS as readonly string[]).includes(a));
  if (areas.length > 0) f.areas = areas;

  const city = p.get("city")?.trim();
  if (city) f.city = city;

  const near = parts(p.get("near")).map(num);
  if (near.length === 3 && within(near[0], -90, 90) && within(near[1], -180, 180) && near[2]! > 0 && near[2]! <= 500) {
    f.near = { lat: near[0], lng: near[1], radiusMi: near[2]! };
  }

  const b = parts(p.get("bounds")).map(num);
  if (b.length === 4 && within(b[0], -90, 90) && within(b[1], -90, 90) && within(b[2], -180, 180) && within(b[3], -180, 180) && b[0] >= b[1]) {
    f.bounds = { n: b[0], s: b[1], e: b[2], w: b[3] };
  }

  const cuisines = parts(p.get("cuisines"));
  if (cuisines.length > 0) f.cuisines = cuisines;

  const priceMin = int(p.get("priceMin") ?? undefined);
  if (within(priceMin, 1, 4)) f.priceMin = priceMin as PriceTier;
  const priceMax = int(p.get("priceMax") ?? undefined);
  if (within(priceMax, 1, 4)) f.priceMax = priceMax as PriceTier;

  const unknownPrice = bool(p.get("includeUnknownPrice") ?? undefined);
  if (unknownPrice !== undefined) f.includeUnknownPrice = unknownPrice;

  const minGoogle = num(p.get("minGoogle") ?? undefined);
  if (within(minGoogle, 0, 5)) f.minGoogle = minGoogle;
  const minReviews = int(p.get("minReviews") ?? undefined);
  if (minReviews !== undefined && minReviews >= 0) f.minReviews = minReviews;
  const minHealth = num(p.get("minHealth") ?? undefined);
  if (within(minHealth, 0, 100)) f.minHealth = minHealth;

  const grade = p.get("minGrade")?.trim().toUpperCase();
  if (grade && (GRADES as readonly string[]).includes(grade)) f.minGrade = grade as Grade;

  const noInspection = bool(p.get("includeNoInspection") ?? undefined);
  if (noInspection !== undefined) f.includeNoInspection = noInspection;

  return f;
}

export function sortFromSearchParams(p: URLSearchParams): SortKey {
  const s = p.get("sort")?.trim().toLowerCase();
  return s && (SORTS as readonly string[]).includes(s) ? (s as SortKey) : DEFAULT_SORT;
}

/** Everything the browse page keeps in the URL. */
export interface BrowseState {
  /** `filters.near` is ignored here: coordinates never enter the URL. */
  filters: Filters;
  sort: SortKey;
  /** Near-me is on (radius only); coordinates are resolved separately and never stored here. */
  nearMe: { radiusMi: number } | null;
}

export const EMPTY_BROWSE_STATE: BrowseState = { filters: {}, sort: DEFAULT_SORT, nearMe: null };

export function browseStateFromSearchParams(p: URLSearchParams): BrowseState {
  const filters = searchParamsToFilters(p);
  delete filters.near; // a hand-written `near=` is not honoured: the URL carries no coordinates
  const r = num(p.get("nearme") ?? undefined);
  return {
    filters,
    sort: sortFromSearchParams(p),
    nearMe: r !== undefined && r > 0 && r <= 500 ? { radiusMi: r } : null,
  };
}

/** Canonical browser query string (no leading "?"). */
export function browseQueryString(state: BrowseState): string {
  const { near: _near, ...rest } = state.filters;
  void _near;
  const p = filtersToSearchParams(rest);
  if (state.nearMe) p.set("nearme", fmt(state.nearMe.radiusMi));
  if (state.sort !== DEFAULT_SORT) p.set("sort", state.sort);
  return p.toString();
}

/**
 * Query string for GET /api/restaurants. Coordinates (rounded to 2 decimals) are merged in here
 * and only here; without coordinates the near filter is simply not sent.
 */
export function apiQueryString(
  state: BrowseState,
  coords: { lat: number; lng: number } | null,
  opts: { cursor?: string | null; limit?: number } = {},
): string {
  const { near: _near, ...rest } = state.filters;
  void _near;
  const filters: Filters = { ...rest };
  if (state.nearMe && coords) {
    filters.near = { lat: roundCoord(coords.lat), lng: roundCoord(coords.lng), radiusMi: state.nearMe.radiusMi };
  }
  const p = filtersToSearchParams(filters);
  if (state.sort !== DEFAULT_SORT) p.set("sort", state.sort);
  if (opts.cursor) p.set("cursor", opts.cursor);
  if (opts.limit !== undefined) p.set("limit", String(opts.limit));
  return p.toString();
}

export type FilterLabel = "Area" | "Cuisine" | "Price" | "Google rating" | "Reviews" | "Health grade" | "Near me";

/** One label per active filter control (the include-* checkboxes only qualify another filter). */
export function activeFilterLabels(state: BrowseState): FilterLabel[] {
  const f = state.filters;
  const out: FilterLabel[] = [];
  if (f.areas?.length) out.push("Area");
  if (f.cuisines?.length) out.push("Cuisine");
  if (f.priceMin !== undefined || f.priceMax !== undefined) out.push("Price");
  if (f.minGoogle !== undefined) out.push("Google rating");
  if (f.minReviews !== undefined) out.push("Reviews");
  if (f.minGrade !== undefined || f.minHealth !== undefined) out.push("Health grade");
  if (state.nearMe) out.push("Near me");
  return out;
}

/** Clears one control (and the checkbox that only qualifies it); everything else is kept. */
export function clearFilter(state: BrowseState, label: FilterLabel): BrowseState {
  const filters: Filters = { ...state.filters };
  let nearMe = state.nearMe;
  switch (label) {
    case "Area":
      delete filters.areas;
      break;
    case "Cuisine":
      delete filters.cuisines;
      break;
    case "Price":
      delete filters.priceMin;
      delete filters.priceMax;
      delete filters.includeUnknownPrice;
      break;
    case "Google rating":
      delete filters.minGoogle;
      break;
    case "Reviews":
      delete filters.minReviews;
      break;
    case "Health grade":
      delete filters.minGrade;
      delete filters.minHealth;
      delete filters.includeNoInspection;
      break;
    case "Near me":
      nearMe = null;
      break;
  }
  return { ...state, filters, nearMe };
}

/** Adds or removes a cuisine; sorted so the URL is canonical whatever order they were picked in. */
export function toggleCuisine(current: string[] | undefined, slug: string): string[] | undefined {
  const set = new Set(current ?? []);
  if (set.has(slug)) set.delete(slug);
  else set.add(slug);
  return set.size === 0 ? undefined : [...set].sort();
}

/**
 * The four price buttons form a range. Clicking outside the range extends it; clicking inside a
 * wider range narrows it to that tier; clicking the only selected tier clears the range.
 */
export function nextPriceRange(
  current: { priceMin?: PriceTier | undefined; priceMax?: PriceTier | undefined },
  tier: PriceTier,
): { priceMin?: PriceTier; priceMax?: PriceTier } {
  const a = current.priceMin ?? current.priceMax;
  const b = current.priceMax ?? current.priceMin;
  if (a === undefined || b === undefined) return { priceMin: tier, priceMax: tier };
  if (tier < a) return { priceMin: tier, priceMax: b };
  if (tier > b) return { priceMin: a, priceMax: tier };
  if (a === b) return {};
  return { priceMin: tier, priceMax: tier };
}

/**
 * "Search this area": the map's rounded bounds become a filter. The Area, City and Near me filters
 * would conflict with an explicit box (they pick a different region), so they are dropped.
 */
export function applyMapArea(state: BrowseState, bounds: { n: number; s: number; e: number; w: number }): BrowseState {
  const { areas: _a, city: _c, near: _n, ...rest } = state.filters;
  void _a;
  void _c;
  void _n;
  return { ...state, filters: { ...rest, bounds }, nearMe: null };
}

export function clearMapArea(state: BrowseState): BrowseState {
  const { bounds: _b, ...rest } = state.filters;
  void _b;
  return { ...state, filters: rest };
}

/** What "Search this area" replaces in this state (only what is actually set), in reading order. */
export function mapAreaDrops(state: BrowseState): string[] {
  const out: string[] = [];
  if (state.filters.areas?.length) out.push("Area");
  if (state.filters.city !== undefined && state.filters.city.trim() !== "") out.push("City");
  if (state.nearMe) out.push("Near me");
  return out;
}

/** "Area", "Area and City", "Area, City and Near me". */
export function joinList(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
