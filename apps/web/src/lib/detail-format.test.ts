import { describe, expect, it } from "vitest";
import { summarizeHealth, type HealthSummary } from "@askkevin/core";
import {
  DETAIL_TITLE_FALLBACK,
  backAction,
  detailTitle,
  healthBasis,
  inspectionRows,
  latestInspectionText,
  windowCutoff,
} from "./detail-format";

const health = (over: Partial<HealthSummary> = {}): HealthSummary => ({
  average: 94,
  grade: "A",
  latestScore: 96,
  latestOn: "2026-08-01",
  count: 3,
  ...over,
});
const insp = (inspectedOn: string, score: number, id = inspectedOn) => ({ id, inspectedOn, score });

describe("windowCutoff", () => {
  it("is 24 calendar months back as an ISO date, day clamped", () => {
    expect(windowCutoff(new Date("2026-10-29T12:00:00Z"))).toBe("2024-10-29");
    expect(windowCutoff(new Date("2026-02-28T00:00:00Z"))).toBe("2024-02-28");
    expect(windowCutoff(new Date("2028-02-29T00:00:00Z"))).toBe("2026-02-28");
    expect(windowCutoff(new Date("2026-03-31T00:00:00Z"))).toBe("2024-03-31");
  });
});

describe("inspectionRows", () => {
  const now = new Date("2026-10-29T12:00:00Z");

  it("keeps the API order, derives the grade from the score and marks old inspections", () => {
    const rows = inspectionRows([insp("2026-08-01", 96), insp("2025-12-01", 84), insp("2024-10-29", 71), insp("2024-10-28", 55), insp("2020-01-01", 88)], now);
    expect(rows.map((r) => [r.date, r.score, r.grade, r.outsideWindow])).toEqual([
      ["2026-08-01", 96, "A", false],
      ["2025-12-01", 84, "B", false],
      ["2024-10-29", 71, "C", false], // exactly on the cutoff is inside, like the average
      ["2024-10-28", 55, "F", true],
      ["2020-01-01", 88, "B", true],
    ]);
  });

  it("agrees with the API's own 24-month rule for every day around the cutoff", () => {
    for (let d = -3; d <= 3; d++) {
      const cutoff = new Date(`${windowCutoff(now)}T00:00:00Z`);
      const date = new Date(cutoff.getTime() + d * 86_400_000).toISOString().slice(0, 10);
      const counted = summarizeHealth([insp(date, 90)], now).count === 1;
      expect(inspectionRows([insp(date, 90)], now)[0]!.outsideWindow).toBe(!counted);
    }
  });

  it("is empty for no inspections", () => {
    expect(inspectionRows([], now)).toEqual([]);
  });
});

describe("healthBasis and latestInspectionText", () => {
  it("states the basis only for a graded average", () => {
    expect(healthBasis(health())).toBe("Average of 3 inspections in the last 24 months");
    expect(healthBasis(health({ count: 1 }))).toBe("Average of 1 inspection in the last 24 months");
    expect(healthBasis(health({ average: null, grade: null, count: 0 }))).toBeNull();
    expect(healthBasis(health({ average: null, grade: null, count: 0, latestOn: null, latestScore: null }))).toBeNull();
  });

  it("gives the latest inspection when there is one", () => {
    expect(latestInspectionText(health())).toBe("Latest inspection 2026-08-01, score 96");
    expect(latestInspectionText(health({ latestOn: null, latestScore: null }))).toBeNull();
  });
});

describe("detailTitle", () => {
  it("is the restaurant name plus the app name, or the static fallback", () => {
    expect(detailTitle("Cumming Square Osteria")).toBe("Cumming Square Osteria – Ask Kevin");
    expect(detailTitle(null)).toBe(DETAIL_TITLE_FALLBACK);
    expect(detailTitle("  ")).toBe(DETAIL_TITLE_FALLBACK);
    expect(DETAIL_TITLE_FALLBACK).toBe("Restaurant – Ask Kevin");
  });
});

describe("backAction", () => {
  const origin = "https://ask.example";
  it("goes back in history when the previous page is the browse page, keeping its query", () => {
    expect(backAction("https://ask.example/?areas=cobb&minGrade=A", origin)).toEqual({ kind: "history", href: "/?areas=cobb&minGrade=A" });
    expect(backAction("https://ask.example/", origin)).toEqual({ kind: "history", href: "/" });
  });
  it("links to the browse page otherwise (direct visit, other site, other page, garbage)", () => {
    const link = { kind: "link", href: "/" };
    expect(backAction("", origin)).toEqual(link);
    expect(backAction("https://elsewhere.example/?areas=cobb", origin)).toEqual(link);
    expect(backAction("https://ask.example/restaurants/abc", origin)).toEqual(link);
    expect(backAction("not a url", origin)).toEqual(link);
  });
});
