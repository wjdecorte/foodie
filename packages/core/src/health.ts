import type { Grade, HealthSummary, Inspection } from "./types";

const WINDOW_MONTHS = 24;
const MAX_INSPECTIONS = 5;

export function gradeFor(score: number): Grade {
  if (score >= 90) return "A";
  if (score >= 80) return "B";
  if (score >= 70) return "C";
  return "F";
}

/** ISO date (YYYY-MM-DD, UTC) of `now` minus 24 calendar months, day clamped. */
function cutoffDate(now: Date): string {
  const target = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - WINDOW_MONTHS, 1),
  );
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(now.getUTCDate(), lastDay));
  return target.toISOString().slice(0, 10);
}

export function summarizeHealth(
  inspections: Inspection[],
  now: Date,
): HealthSummary {
  const seen = new Set<string>();
  const unique = inspections.filter((i) => {
    if (seen.has(i.id)) return false;
    seen.add(i.id);
    return true;
  });
  const sorted = [...unique].sort((a, b) =>
    a.inspectedOn < b.inspectedOn ? 1 : a.inspectedOn > b.inspectedOn ? -1 : 0,
  );
  const latest = sorted[0];
  if (!latest) {
    return {
      average: null,
      grade: null,
      latestScore: null,
      latestOn: null,
      count: 0,
    };
  }
  const cutoff = cutoffDate(now);
  const included = sorted
    .filter((i) => i.inspectedOn >= cutoff)
    .slice(0, MAX_INSPECTIONS);
  if (included.length === 0) {
    return {
      average: null,
      grade: null,
      latestScore: latest.score,
      latestOn: latest.inspectedOn,
      count: 0,
    };
  }
  const mean =
    included.reduce((sum, i) => sum + i.score, 0) / included.length;
  const average = Math.round(mean * 10) / 10;
  return {
    average,
    grade: gradeFor(average),
    latestScore: latest.score,
    latestOn: latest.inspectedOn,
    count: included.length,
  };
}
