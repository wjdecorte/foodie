import { APP_NAME, gradeFor, type Grade, type HealthSummary, type Inspection } from "@askkevin/core";

/** Pure view-model helpers for the restaurant detail page. No DOM, no React. */

export const DETAIL_TITLE_FALLBACK = `Restaurant – ${APP_NAME}`;

/** `<name> – Ask Kevin`, or the static fallback while the name is unknown. */
export function detailTitle(name: string | null | undefined): string {
  const n = name?.trim();
  return n ? `${n} – ${APP_NAME}` : DETAIL_TITLE_FALLBACK;
}

export interface InspectionRow {
  id: string;
  /** YYYY-MM-DD as stored. */
  date: string;
  score: number;
  grade: Grade;
  /** Not part of the API's average: older than the 24-month window, or beyond the 5 most recent. */
  notInAverage: boolean;
}

/**
 * All inspections newest first, each with its grade and whether the average used it. No client clock and no
 * date maths: the API's `health.count` is how many of the newest inspections it averaged, so the first
 * `count` rows are in the average and the rest are not. The API already sorts newest first; the stable
 * date sort here only guards that assumption (equal dates keep the API's order, as core does).
 */
export function inspectionRows(inspections: readonly Inspection[], healthCount: number): InspectionRow[] {
  const sorted = [...inspections].sort((a, b) => (a.inspectedOn < b.inspectedOn ? 1 : a.inspectedOn > b.inspectedOn ? -1 : 0));
  return sorted.map((i, index) => ({
    id: i.id,
    date: i.inspectedOn,
    score: i.score,
    grade: gradeFor(i.score),
    notInAverage: index >= healthCount,
  }));
}

/** What the average is made of, or null when there is no average. */
export function healthBasis(h: HealthSummary): string | null {
  if (h.grade === null || h.average === null) return null;
  return `Average of ${h.count} ${h.count === 1 ? "inspection" : "inspections"} in the last 24 months`;
}

export function latestInspectionText(h: HealthSummary): string | null {
  if (h.latestOn === null || h.latestScore === null) return null;
  return `Latest inspection ${h.latestOn}, score ${h.latestScore}`;
}

export type BackAction = { kind: "history"; href: string } | { kind: "link"; href: "/" };

/**
 * "Back to results": step back in history when the previous page was the browse page (same
 * origin, path "/"), which restores its filters and scroll; otherwise a plain link to "/".
 * `href` is the browse URL (with its query) so even a middle-click lands on the same filters.
 */
export function backAction(referrer: string, origin: string): BackAction {
  try {
    const u = new URL(referrer);
    if (u.origin === origin && u.pathname === "/") return { kind: "history", href: `${u.pathname}${u.search}` };
  } catch {
    // no referrer, or not a URL
  }
  return { kind: "link", href: "/" };
}
