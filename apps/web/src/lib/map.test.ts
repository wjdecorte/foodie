import { describe, expect, it } from "vitest";
import type { RestaurantView } from "@askkevin/core";
import {
  boundsOfPoints,
  markerAccessibleName,
  markerRampTier,
  markerRatingText,
  roundMapBounds,
  viewportMoved,
  viewsToMarkers,
  MIN_FIT_SPAN_DEG,
} from "./map";

const view = (id: string, lat: number | null, lng: number | null, rating: number | null | undefined, status: "ok" | "unavailable" = "ok"): RestaurantView =>
  ({
    establishment: { id, name: `Place ${id}`, lat, lng },
    google: rating === undefined ? null : status === "ok" ? { status: "ok", rating } : { status: "unavailable" },
  }) as unknown as RestaurantView;

describe("roundMapBounds", () => {
  it("rounds to 3 decimals and maps the Google literal to n/s/e/w", () => {
    expect(roundMapBounds({ north: 34.123456, south: 33.9994, east: -84.0005, west: -84.5556 })).toEqual({
      n: 34.123,
      s: 33.999,
      e: -84,
      w: -84.556,
    });
  });
  it("clamps to the valid coordinate range", () => {
    expect(roundMapBounds({ north: 91, south: -95, east: 200, west: -300 })).toEqual({ n: 90, s: -90, e: 180, w: -180 });
  });
  it("keeps north at or above south after rounding", () => {
    const b = roundMapBounds({ north: 33.00049, south: 33.00051, east: -84, west: -85 });
    expect(b.n).toBeGreaterThanOrEqual(b.s);
  });
});

describe("marker rating text and ramp", () => {
  it("shows one decimal or an em dash", () => {
    expect(markerRatingText(4.7)).toBe("4.7");
    expect(markerRatingText(5)).toBe("5.0");
    expect(markerRatingText(null)).toBe("—");
    expect(markerRatingText(undefined)).toBe("—");
    expect(markerRatingText(Number.NaN)).toBe("—");
  });
  it("uses a fixed ramp", () => {
    expect(markerRampTier(null)).toBe(0);
    expect(markerRampTier(3.9)).toBe(1);
    expect(markerRampTier(4.0)).toBe(2);
    expect(markerRampTier(4.4)).toBe(2);
    expect(markerRampTier(4.5)).toBe(3);
    expect(markerRampTier(4.7)).toBe(3);
    expect(markerRampTier(4.8)).toBe(4);
    expect(markerRampTier(5)).toBe(4);
  });
  it("names the marker for assistive technology", () => {
    expect(markerAccessibleName("Pho Place", 4.7)).toBe("Pho Place, Google rating 4.7");
    expect(markerAccessibleName("Pho Place", null)).toBe("Pho Place, Google rating unavailable");
  });
});

describe("viewsToMarkers", () => {
  it("maps views to marker data and carries only id, name, position and rating", () => {
    const m = viewsToMarkers([view("a", 33.9, -84.2, 4.6)]);
    expect(m).toEqual([{ id: "a", name: "Place a", lat: 33.9, lng: -84.2, rating: 4.6 }]);
  });
  it("uses a null rating when Google is unavailable, unmatched or unrated", () => {
    const m = viewsToMarkers([view("a", 1, 1, 4, "unavailable"), view("b", 1, 1, undefined), view("c", 1, 1, null)]);
    expect(m.map((x) => x.rating)).toEqual([null, null, null]);
  });
  it("skips restaurants without usable coordinates", () => {
    const m = viewsToMarkers([view("a", null, -84, 4), view("b", 33, null, 4), view("c", Number.NaN, 1, 4), view("d", 33, -84, 4)]);
    expect(m.map((x) => x.id)).toEqual(["d"]);
  });
});

describe("boundsOfPoints", () => {
  it("returns null for no points", () => {
    expect(boundsOfPoints([])).toBeNull();
  });
  it("covers every point", () => {
    expect(boundsOfPoints([{ lat: 33, lng: -85 }, { lat: 34, lng: -84 }])).toEqual({ north: 34, south: 33, east: -84, west: -85 });
  });
  it("pads a single point so the map does not zoom to the maximum", () => {
    const b = boundsOfPoints([{ lat: 33, lng: -84 }])!;
    expect(b.north - b.south).toBeCloseTo(MIN_FIT_SPAN_DEG);
    expect(b.east - b.west).toBeCloseTo(MIN_FIT_SPAN_DEG);
  });
});

describe("viewportMoved", () => {
  const base = { north: 34, south: 33, east: -84, west: -85 };
  it("ignores tiny differences", () => {
    expect(viewportMoved(base, { north: 34.001, south: 33.001, east: -83.999, west: -84.999 })).toBe(false);
  });
  it("detects a pan", () => {
    expect(viewportMoved(base, { north: 34.2, south: 33.2, east: -83.8, west: -84.8 })).toBe(true);
  });
  it("detects a zoom", () => {
    expect(viewportMoved(base, { north: 33.75, south: 33.25, east: -84.25, west: -84.75 })).toBe(true);
  });
  it("treats a missing baseline as not moved", () => {
    expect(viewportMoved(null, base)).toBe(false);
  });
});
