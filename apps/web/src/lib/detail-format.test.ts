import { describe, expect, it } from "vitest";
import { type HealthSummary } from "@askkevin/core";
import {
  DETAIL_TITLE_FALLBACK,
  backAction,
  detailTitle,
  healthBasis,
  inspectionRows,
  latestInspectionText,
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

describe("inspectionRows", () => {
  const five = [insp("2026-08-01", 96), insp("2026-05-01", 84), insp("2026-02-01", 71), insp("2024-10-28", 55), insp("2020-01-01", 88)];

  it("keeps newest first and derives the grade from the score", () => {
    expect(inspectionRows(five, 5).map((r) => [r.date, r.score, r.grade])).toEqual([
      ["2026-08-01", 96, "A"],
      ["2026-05-01", 84, "B"],
      ["2026-02-01", 71, "C"],
      ["2024-10-28", 55, "F"],
      ["2020-01-01", 88, "B"],
    ]);
  });

  it("labels by the API's health.count: the first `count` rows are in the average, the rest are not", () => {
    expect(inspectionRows(five, 3).map((r) => r.notInAverage)).toEqual([false, false, false, true, true]);
    expect(inspectionRows(five, 5).map((r) => r.notInAverage)).toEqual([false, false, false, false, false]);
    expect(inspectionRows(five, 0).every((r) => r.notInAverage)).toBe(true); // stale: nothing in the window
  });

  it("labels a 6th in-window inspection (beyond the 5 most recent) too", () => {
    const six = [...five.slice(0, 3), insp("2026-01-01", 90), insp("2025-12-01", 90), insp("2025-11-01", 90)];
    expect(inspectionRows(six, 5).map((r) => r.notInAverage)).toEqual([false, false, false, false, false, true]);
  });

  it("sorts defensively when the API order is not newest first", () => {
    expect(inspectionRows([insp("2020-01-01", 88), insp("2026-08-01", 96)], 1).map((r) => [r.date, r.notInAverage])).toEqual([
      ["2026-08-01", false],
      ["2020-01-01", true],
    ]);
  });

  it("is empty for no inspections", () => {
    expect(inspectionRows([], 0)).toEqual([]);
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
