import { haversineMiles, type Grade, type HealthSummary, type PriceTier, type RatingInfo } from "@askkevin/core";

/** Pure view-model helpers for a result row. No DOM, no React. */

/** Generic Georgia DPH inspection portal (the record is not deep-linkable per restaurant). */
export const DPH_PORTAL_URL = "https://ga.healthinspections.us/stateofgeorgia/";

const tenths = (n: number): number => Math.round(n * 10) / 10;

/** Miles as shown on the mile-marker badge: `0.4 mi`, `9.9 mi`, `12 mi`; `<0.1 mi` for almost zero. */
export function formatDistance(miles: number): string | null {
  if (!Number.isFinite(miles) || miles < 0) return null;
  const t = tenths(miles);
  if (t >= 10) return `${Math.round(miles)} mi`;
  if (t < 0.1) return "<0.1 mi";
  return `${t.toFixed(1)} mi`;
}

/** Google rating, always one decimal (`4.0`), or null. */
export function formatRating(rating: number | null | undefined): string | null {
  if (rating === null || rating === undefined || !Number.isFinite(rating)) return null;
  return tenths(rating).toFixed(1);
}

/** Review count with thousands separators (`1,234`), or null. `0` is a real count. */
export function formatReviewCount(count: number | null | undefined): string | null {
  if (count === null || count === undefined || !Number.isFinite(count) || count < 0) return null;
  return Math.round(count).toLocaleString("en-US");
}

/** Health average as given by the API, one decimal at most (`94`, `93.4`), or null. */
export function formatAverage(average: number | null | undefined): string | null {
  if (average === null || average === undefined || !Number.isFinite(average)) return null;
  const t = tenths(average);
  return Number.isInteger(t) ? String(t) : t.toFixed(1);
}

export type HealthState =
  | { kind: "graded"; grade: Grade; average: string }
  | { kind: "stale" }
  | { kind: "none" };

/** Never invents a grade: graded only when the API gave both a grade and an average. */
export function healthState(h: HealthSummary): HealthState {
  const average = formatAverage(h.average);
  if (h.grade !== null && average !== null) return { kind: "graded", grade: h.grade, average };
  if (h.latestOn !== null && h.count === 0) return { kind: "stale" };
  return { kind: "none" };
}

/** Accessible name / text of the health slot. */
export function gradeLabel(h: HealthSummary): string {
  const s = healthState(h);
  if (s.kind === "graded") return `Health grade ${s.grade}, average ${s.average}`;
  if (s.kind === "stale") return "No inspection in the last 24 months";
  return "No inspection on record";
}

/** Text of the disclosure that explains the number, or null when there is nothing to explain. */
export function healthDisclosureText(h: HealthSummary): string | null {
  const latest = h.latestOn !== null && h.latestScore !== null ? `; latest ${h.latestOn} score ${h.latestScore}` : "";
  if (healthState(h).kind === "graded") {
    return `Average of ${h.count} ${h.count === 1 ? "inspection" : "inspections"} in the last 24 months${latest}.`;
  }
  if (latest) return `No inspections in the last 24 months${latest}.`;
  return null;
}

export type RatingState =
  | { kind: "ok"; rating: string; reviews: string | null; url: string | null }
  | { kind: "unrated"; url: string | null }
  | { kind: "unavailable"; url: string | null };

/** Rating block state from the API's Google block: ok, ok-but-unrated, or unavailable/missing. */
export function ratingState(google: RatingInfo | null | undefined): RatingState {
  if (!google) return { kind: "unavailable", url: null };
  const url = google.url ? google.url : null;
  if (google.status !== "ok") return { kind: "unavailable", url };
  const rating = formatRating(google.rating);
  if (rating === null) return { kind: "unrated", url };
  return { kind: "ok", rating, reviews: formatReviewCount(google.reviewCount), url };
}

/** `$$` with the unused tiers separately so the row can dim them: `{ filled: "$$", rest: "$$" }`. */
export function priceLabel(tier: PriceTier | null | undefined): { filled: string; rest: string; name: string } | null {
  if (tier !== 1 && tier !== 2 && tier !== 3 && tier !== 4) return null;
  return { filled: "$".repeat(tier), rest: "$".repeat(4 - tier), name: `Price tier ${tier} of 4` };
}

export type MarkerLabel = { kind: "distance" | "city"; text: string };

/**
 * Mile-marker badge content. With the user's rounded position in memory (Near me active) it is
 * miles from that position, computed here; otherwise the city name. Coordinates go nowhere.
 */
export function markerLabel(
  restaurant: { city: string; lat: number; lng: number },
  origin: { lat: number; lng: number } | null,
): MarkerLabel {
  if (origin) {
    const text = formatDistance(haversineMiles(origin, restaurant));
    if (text) return { kind: "distance", text };
  }
  return { kind: "city", text: restaurant.city };
}
