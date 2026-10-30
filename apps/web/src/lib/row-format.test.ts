import { describe, expect, it } from "vitest";
import type { HealthSummary, RatingInfo } from "@askkevin/core";
import {
  DPH_PORTAL_URL,
  formatAverage,
  formatDistance,
  formatRating,
  formatReviewCount,
  gradeLabel,
  healthDisclosureText,
  healthState,
  markerLabel,
  priceLabel,
  ratingState,
} from "./row-format";

const health = (over: Partial<HealthSummary> = {}): HealthSummary => ({
  average: 94,
  grade: "A",
  latestScore: 96,
  latestOn: "2026-09-12",
  count: 3,
  ...over,
});

const google = (over: Partial<RatingInfo> = {}): RatingInfo => ({
  provider: "google",
  rating: 4.6,
  reviewCount: 812,
  priceTier: 2,
  cuisines: [],
  url: "https://maps.example/p",
  status: "ok",
  ...over,
});

describe("formatDistance", () => {
  it.each([
    [0.04, "<0.1 mi"],
    [0.05, "0.1 mi"],
    [0.4, "0.4 mi"],
    [0.44, "0.4 mi"],
    [9.94, "9.9 mi"],
    [9.95, "10 mi"],
    [10, "10 mi"],
    [12.4, "12 mi"],
    [12.5, "13 mi"],
    [123.2, "123 mi"],
    [0, "<0.1 mi"],
  ])("%s -> %s", (n, text) => {
    expect(formatDistance(n)).toBe(text);
  });
  it("returns null for values that are not distances", () => {
    expect(formatDistance(Number.NaN)).toBeNull();
    expect(formatDistance(-1)).toBeNull();
    expect(formatDistance(Infinity)).toBeNull();
  });
});

describe("formatRating and formatReviewCount", () => {
  it("always shows one decimal", () => {
    expect(formatRating(4.6)).toBe("4.6");
    expect(formatRating(4)).toBe("4.0");
    expect(formatRating(4.55)).toBe("4.6");
  });
  it("is null for a missing or invalid rating", () => {
    expect(formatRating(null)).toBeNull();
    expect(formatRating(Number.NaN)).toBeNull();
  });
  it("groups thousands and keeps 0", () => {
    expect(formatReviewCount(812)).toBe("812");
    expect(formatReviewCount(1234)).toBe("1,234");
    expect(formatReviewCount(1234567)).toBe("1,234,567");
    expect(formatReviewCount(0)).toBe("0");
  });
  it("is null for a missing or invalid count", () => {
    expect(formatReviewCount(null)).toBeNull();
    expect(formatReviewCount(-3)).toBeNull();
    expect(formatReviewCount(Number.NaN)).toBeNull();
  });
});

describe("formatAverage", () => {
  it("shows whole numbers without a decimal and others with one", () => {
    expect(formatAverage(94)).toBe("94");
    expect(formatAverage(93.4)).toBe("93.4");
    expect(formatAverage(93.4)).toBe("93.4");
    expect(formatAverage(81.5)).toBe("81.5");
    expect(formatAverage(100)).toBe("100");
    expect(formatAverage(70.04)).toBe("70");
  });
  it("is null for null and non-finite", () => {
    expect(formatAverage(null)).toBeNull();
    expect(formatAverage(Number.NaN)).toBeNull();
  });
});

describe("healthState and gradeLabel", () => {
  it("graded", () => {
    expect(healthState(health())).toEqual({ kind: "graded", grade: "A", average: "94" });
    expect(gradeLabel(health())).toBe("Health grade A, average 94");
    expect(gradeLabel(health({ average: 93.4, grade: "A" }))).toBe("Health grade A, average 93.4");
    expect(gradeLabel(health({ average: 68, grade: "F" }))).toBe("Health grade F, average 68");
  });
  it("none: no inspections", () => {
    const none = health({ average: null, grade: null, latestScore: null, latestOn: null, count: 0 });
    expect(healthState(none)).toEqual({ kind: "none" });
    expect(gradeLabel(none)).toBe("No inspection on record");
  });
  it("stale: an inspection exists but none in the 24-month window", () => {
    const stale = health({ average: null, grade: null, count: 0, latestOn: "2022-01-05", latestScore: 88 });
    expect(healthState(stale)).toEqual({ kind: "stale" });
    expect(gradeLabel(stale)).toBe("No inspection in the last 24 months");
  });
  it("a grade without an average, or an average without a grade, is not shown as graded", () => {
    expect(healthState(health({ average: null }))).toEqual({ kind: "none" });
    expect(healthState(health({ grade: null }))).toEqual({ kind: "none" });
  });
});

describe("healthDisclosureText", () => {
  it("states count, window, latest date and score", () => {
    expect(healthDisclosureText(health())).toBe(
      "Average of 3 inspections in the last 24 months; latest 2026-09-12 score 96.",
    );
  });
  it("uses the singular for one inspection", () => {
    expect(healthDisclosureText(health({ count: 1 }))).toBe(
      "Average of 1 inspection in the last 24 months; latest 2026-09-12 score 96.",
    );
  });
  it("omits the latest clause when it is unknown", () => {
    expect(healthDisclosureText(health({ latestOn: null, latestScore: null }))).toBe(
      "Average of 3 inspections in the last 24 months.",
    );
  });
  it("describes a stale record", () => {
    expect(healthDisclosureText(health({ average: null, grade: null, count: 0, latestOn: "2022-01-05", latestScore: 88 }))).toBe(
      "No inspections in the last 24 months; latest 2022-01-05 score 88.",
    );
  });
  it("is null when there is nothing to disclose", () => {
    expect(healthDisclosureText(health({ average: null, grade: null, count: 0, latestOn: null, latestScore: null }))).toBeNull();
  });
  it("links to the generic DPH portal", () => {
    expect(DPH_PORTAL_URL).toBe("https://ga.healthinspections.us/stateofgeorgia/");
  });
});

describe("ratingState", () => {
  it("ok", () => {
    expect(ratingState(google())).toEqual({ kind: "ok", rating: "4.6", reviews: "812", url: "https://maps.example/p" });
    expect(ratingState(google({ reviewCount: 1234 }))).toMatchObject({ reviews: "1,234" });
    expect(ratingState(google({ reviewCount: 0 }))).toMatchObject({ reviews: "0" });
    expect(ratingState(google({ reviewCount: null }))).toMatchObject({ reviews: null });
  });
  it("unrated when ok but no rating", () => {
    expect(ratingState(google({ rating: null, reviewCount: null }))).toEqual({ kind: "unrated", url: "https://maps.example/p" });
  });
  it("unavailable for status unavailable and for a missing google block", () => {
    expect(ratingState(google({ status: "unavailable" }))).toEqual({ kind: "unavailable", url: "https://maps.example/p" });
    expect(ratingState(null)).toEqual({ kind: "unavailable", url: null });
  });
  it("drops an empty url", () => {
    expect(ratingState(google({ url: "" }))).toMatchObject({ url: null });
  });
});

describe("priceLabel", () => {
  it("maps tiers to dollars", () => {
    expect(priceLabel(1)).toEqual({ filled: "$", rest: "$$$", name: "Price tier 1 of 4" });
    expect(priceLabel(4)).toEqual({ filled: "$$$$", rest: "", name: "Price tier 4 of 4" });
  });
  it("is null when not listed or out of range", () => {
    expect(priceLabel(null)).toBeNull();
    expect(priceLabel(undefined)).toBeNull();
    expect(priceLabel(0 as never)).toBeNull();
  });
});

describe("markerLabel", () => {
  const r = { city: "Alpharetta", lat: 34.08, lng: -84.29 };
  it("shows the city without a position or when Near me is off", () => {
    expect(markerLabel(r, null)).toEqual({ kind: "city", text: "Alpharetta" });
  });
  it("shows miles from the held position", () => {
    const m = markerLabel(r, { lat: 34.07, lng: -84.29 });
    expect(m.kind).toBe("distance");
    expect(m.text).toBe("0.7 mi");
  });
  it("falls back to the city if the distance is not computable", () => {
    expect(markerLabel(r, { lat: Number.NaN, lng: 0 })).toEqual({ kind: "city", text: "Alpharetta" });
  });
});
