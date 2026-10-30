import { APP_NAME, gradeFor, type Grade, type HealthSummary, type Inspection } from "@askkevin/core";

/** Pure view-model helpers for the restaurant detail page. No DOM, no React. */

export const DETAIL_TITLE_FALLBACK = `Restaurant – ${APP_NAME}`;

/** `<name> – Ask Kevin`, or the static fallback while the name is unknown. */
export function detailTitle(name: string | null | undefined): string {
  const n = name?.trim();
  return n ? `${n} – ${APP_NAME}` : DETAIL_TITLE_FALLBACK;
}

/**
 * ISO date (YYYY-MM-DD, UTC) of `now` minus 24 calendar months, day clamped. The same rule the
 * health average uses (packages/core `summarizeHealth`); a unit test pins the two together.
 */
export function windowCutoff(now: Date): string {
  const target = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 24, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(now.getUTCDate(), lastDay));
  return target.toISOString().slice(0, 10);
}

export interface InspectionRow {
  id: string;
  /** YYYY-MM-DD as stored. */
  date: string;
  score: number;
  grade: Grade;
  /** Older than the 24-month window the average uses (listed, but not part of the average). */
  outsideWindow: boolean;
}

/** All inspections, in the order the API gave them (newest first), with each one's grade and window flag. */
export function inspectionRows(inspections: readonly Inspection[], now: Date): InspectionRow[] {
  const cutoff = windowCutoff(now);
  return inspections.map((i) => ({
    id: i.id,
    date: i.inspectedOn,
    score: i.score,
    grade: gradeFor(i.score),
    outsideWindow: i.inspectedOn < cutoff,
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
