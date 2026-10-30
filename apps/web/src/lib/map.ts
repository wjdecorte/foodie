import type { RestaurantView } from "@askkevin/core";

/*
 * Pure helpers for the map view: everything that can be decided without Google's API or the DOM.
 * Marker data carries only what the list already shows (id, name, position, Google rating); nothing
 * else about a restaurant, and nothing about the user, reaches the map.
 */

export interface MarkerData {
  id: string;
  name: string;
  lat: number;
  lng: number;
  /** Google rating as returned by the API, or null when unavailable / unmatched / unrated. */
  rating: number | null;
}

/** Google's `LatLngBoundsLiteral`. */
export interface BoundsLiteral {
  north: number;
  south: number;
  east: number;
  west: number;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** The URL's `bounds` value: n, s, e, w rounded to 3 decimals (about 100 m), clamped to valid ranges. */
export function roundMapBounds(b: BoundsLiteral): { n: number; s: number; e: number; w: number } {
  const n = round3(clamp(b.north, -90, 90));
  const s = round3(clamp(b.south, -90, 90));
  return {
    n: Math.max(n, s),
    s: Math.min(n, s),
    e: round3(clamp(b.east, -180, 180)),
    w: round3(clamp(b.west, -180, 180)),
  };
}

export function markerRatingText(rating: number | null | undefined): string {
  return typeof rating === "number" && Number.isFinite(rating) ? rating.toFixed(1) : "—";
}

/**
 * Fixed size/emphasis ramp (0 = no rating, smallest and outlined; 4 = 4.8 and up, largest). It only
 * re-expresses the rating already shown on the marker; no other data is implied.
 */
export function markerRampTier(rating: number | null | undefined): 0 | 1 | 2 | 3 | 4 {
  if (typeof rating !== "number" || !Number.isFinite(rating)) return 0;
  if (rating >= 4.8) return 4;
  if (rating >= 4.5) return 3;
  if (rating >= 4.0) return 2;
  return 1;
}

export function markerAccessibleName(name: string, rating: number | null | undefined): string {
  return `${name}, Google rating ${typeof rating === "number" && Number.isFinite(rating) ? rating.toFixed(1) : "unavailable"}`;
}

/** Views to marker data; a restaurant without usable coordinates is skipped (the API never sends one). */
export function viewsToMarkers(views: readonly RestaurantView[]): MarkerData[] {
  const out: MarkerData[] = [];
  for (const v of views) {
    const { id, name, lat, lng } = v.establishment;
    if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const g = v.google;
    out.push({ id, name, lat, lng, rating: g && g.status === "ok" && typeof g.rating === "number" ? g.rating : null });
  }
  return out;
}

/** Smallest span a fit will use, so one marker (or a tight cluster) does not zoom to street level. */
export const MIN_FIT_SPAN_DEG = 0.02;

export function boundsOfPoints(points: readonly { lat: number; lng: number }[]): BoundsLiteral | null {
  if (points.length === 0) return null;
  let north = -Infinity;
  let south = Infinity;
  let east = -Infinity;
  let west = Infinity;
  for (const p of points) {
    north = Math.max(north, p.lat);
    south = Math.min(south, p.lat);
    east = Math.max(east, p.lng);
    west = Math.min(west, p.lng);
  }
  const pad = (lo: number, hi: number): [number, number] => {
    const span = hi - lo;
    if (span >= MIN_FIT_SPAN_DEG) return [lo, hi];
    const grow = (MIN_FIT_SPAN_DEG - span) / 2;
    return [lo - grow, hi + grow];
  };
  [south, north] = pad(south, north);
  [west, east] = pad(west, east);
  return { north, south, east, west };
}

/**
 * Has the viewport moved or zoomed away from `base`? Any edge off by more than `tolerance` of the
 * base span counts (a pan moves edges; a zoom changes the span).
 */
export function viewportMoved(base: BoundsLiteral | null, now: BoundsLiteral, tolerance = 0.03): boolean {
  if (!base) return false;
  const h = Math.abs(base.north - base.south) || MIN_FIT_SPAN_DEG;
  const w = Math.abs(base.east - base.west) || MIN_FIT_SPAN_DEG;
  return (
    Math.abs(now.north - base.north) > h * tolerance ||
    Math.abs(now.south - base.south) > h * tolerance ||
    Math.abs(now.east - base.east) > w * tolerance ||
    Math.abs(now.west - base.west) > w * tolerance
  );
}
