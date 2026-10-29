import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { applyFilters } from "./filters";
import { rating, view } from "./fixtures";
import type { Area, Filters } from "./types";

const ids = (r: { items: { establishment: { id: string } }[] }) =>
  r.items.map((i) => i.establishment.id);

function withoutKey(f: Filters, k: keyof Filters): Filters {
  const copy: Filters = { ...f };
  delete copy[k];
  return copy;
}

describe("applyFilters", () => {
  it("empty filters keep everything", () => {
    const items = [view("a"), view("b")];
    expect(applyFilters(items, {})).toEqual({ items, skipped: [] });
  });

  it("areas, city (case-insensitive)", () => {
    const items = [
      view("a", { est: { area: "cobb", city: "Marietta" } }),
      view("b", { est: { area: null, city: "Atlanta" } }),
    ];
    expect(ids(applyFilters(items, { areas: ["cobb"] }))).toEqual(["a"]);
    expect(ids(applyFilters(items, { city: "atlanta" }))).toEqual(["b"]);
  });

  it("near uses haversine miles, inclusive", () => {
    const items = [
      view("close", { est: { lat: 34.0, lng: -84.3 } }),
      view("far", { est: { lat: 35.0, lng: -84.3 } }),
    ];
    const near = { lat: 34.0, lng: -84.3, radiusMi: 5 };
    expect(ids(applyFilters(items, { near }))).toEqual(["close"]);
    expect(ids(applyFilters(items, { near: { ...near, radiusMi: 0 } }))).toEqual(["close"]);
    expect(ids(applyFilters(items, { near: { ...near, radiusMi: 100 } }))).toEqual(["close", "far"]);
  });

  it("bounds inclusive", () => {
    const items = [
      view("in", { est: { lat: 34.0, lng: -84.3 } }),
      view("out", { est: { lat: 36, lng: -84.3 } }),
    ];
    expect(ids(applyFilters(items, { bounds: { n: 34, s: 33, e: -84, w: -85 } }))).toEqual(["in"]);
  });

  it("cuisines OR within, union of providers", () => {
    const items = [
      view("a", { google: rating("google", { cuisines: ["thai"] }) }),
      view("b", { yelp: rating("yelp", { cuisines: ["pizza"] }) }),
      view("c", { google: null, yelp: null }),
    ];
    expect(ids(applyFilters(items, { cuisines: ["thai", "pizza"] }))).toEqual(["a", "b"]);
    expect(ids(applyFilters(items, { cuisines: ["pizza"] }))).toEqual(["b"]);
  });

  it("price range; unknown excluded unless includeUnknownPrice", () => {
    const items = [
      view("p1", { google: rating("google", { priceTier: 1 }), yelp: null }),
      view("p3", { google: null, yelp: rating("yelp", { priceTier: 3 }) }),
      view("unk", { google: rating("google", { priceTier: null }), yelp: null }),
    ];
    expect(ids(applyFilters(items, { priceMax: 2 }))).toEqual(["p1"]);
    expect(ids(applyFilters(items, { priceMin: 2 }))).toEqual(["p3"]);
    expect(ids(applyFilters(items, { priceMin: 2, includeUnknownPrice: true }))).toEqual(["p3", "unk"]);
    expect(ids(applyFilters(items, { includeUnknownPrice: false }))).toEqual(["p1", "p3", "unk"]);
  });

  it("minHealth excludes no-inspection unless includeNoInspection", () => {
    const none = { average: null, grade: null, latestScore: null, latestOn: null, count: 0 } as const;
    const items = [
      view("good", { health: { average: 95 } }),
      view("bad", { health: { average: 75 } }),
      view("none", { health: none }),
    ];
    expect(ids(applyFilters(items, { minHealth: 90 }))).toEqual(["good"]);
    expect(ids(applyFilters(items, { minHealth: 90, includeNoInspection: true }))).toEqual(["good", "none"]);
  });

  it("minGrade uses A > B > C > F", () => {
    const items = [
      view("a", { health: { average: 95, grade: "A" } }),
      view("b", { health: { average: 85, grade: "B" } }),
      view("c", { health: { average: 75, grade: "C" } }),
      view("f", { health: { average: 50, grade: "F" } }),
      view("n", { health: { average: null, grade: null } }),
    ];
    expect(ids(applyFilters(items, { minGrade: "B" }))).toEqual(["a", "b"]);
    expect(ids(applyFilters(items, { minGrade: "F" }))).toEqual(["a", "b", "c", "f"]);
    expect(ids(applyFilters(items, { minGrade: "A", includeNoInspection: true }))).toEqual(["a", "n"]);
  });

  it("minGoogle / minYelp filter on ok providers", () => {
    const items = [
      view("hi", { google: rating("google", { rating: 4.6 }), yelp: rating("yelp", { rating: 4.2 }) }),
      view("lo", { google: rating("google", { rating: 3.9 }), yelp: rating("yelp", { rating: 3.0 }) }),
      view("nr", { google: rating("google", { rating: null }), yelp: rating("yelp", { rating: null }) }),
    ];
    expect(ids(applyFilters(items, { minGoogle: 4.5 }))).toEqual(["hi"]);
    expect(ids(applyFilters(items, { minYelp: 4 }))).toEqual(["hi"]);
    expect(applyFilters(items, { minYelp: 4 }).skipped).toEqual([]);
  });

  it("unavailable or missing provider keeps item and reports skipped once", () => {
    const items = [
      view("a", { google: rating("google", { status: "unavailable", rating: null }) }),
      view("b", { google: null }),
      view("c", { google: rating("google", { rating: 2 }) }),
    ];
    const r = applyFilters(items, { minGoogle: 4 });
    expect(ids(r)).toEqual(["a", "b"]);
    expect(r.skipped).toEqual(["google"]);
    const r2 = applyFilters(
      [view("x", { google: null, yelp: null })],
      { minYelp: 4, minGoogle: 4 },
    );
    expect(r2.skipped).toEqual(["google", "yelp"]);
  });

  it("minReviews: every ok provider must meet it; unavailable skipped", () => {
    const items = [
      view("both", { google: rating("google", { reviewCount: 60 }), yelp: rating("yelp", { reviewCount: 70 }) }),
      view("one", { google: rating("google", { reviewCount: 60 }), yelp: rating("yelp", { reviewCount: 5 }) }),
      view("nullcount", { google: rating("google", { reviewCount: null }), yelp: null }),
      view("unav", {
        google: rating("google", { status: "unavailable", reviewCount: null }),
        yelp: rating("yelp", { reviewCount: 70 }),
      }),
    ];
    const r = applyFilters(items, { minReviews: 50 });
    expect(ids(r)).toEqual(["both", "unav"]);
    expect(r.skipped).toEqual(["google", "yelp"]);
  });

  it("ANDs across filters", () => {
    const items = [
      view("a", { est: { area: "cobb" }, health: { average: 95, grade: "A" } }),
      view("b", { est: { area: "cobb" }, health: { average: 75, grade: "C" } }),
      view("c", { est: { area: "forsyth" }, health: { average: 95, grade: "A" } }),
    ];
    expect(ids(applyFilters(items, { areas: ["cobb"], minHealth: 90 }))).toEqual(["a"]);
  });

  const arbView = fc.record({
    id: fc.string({ minLength: 1, maxLength: 4 }),
    area: fc.constantFrom("cobb", "forsyth", null),
    avg: fc.option(fc.integer({ min: 40, max: 100 }), { nil: null }),
    g: fc.option(fc.double({ min: 1, max: 5, noNaN: true }), { nil: null }),
    price: fc.constantFrom(1, 2, 3, 4, null),
  }).map((r) =>
    view(r.id, {
      est: { area: r.area },
      health: { average: r.avg, grade: r.avg === null ? null : r.avg >= 90 ? "A" : "B" },
      google: rating("google", { rating: r.g, priceTier: r.price }),
    }),
  );
  const arbFilters: fc.Arbitrary<Filters> = fc.record(
    {
      areas: fc.constant<Area[]>(["cobb"]),
      minHealth: fc.integer({ min: 40, max: 100 }),
      minGoogle: fc.double({ min: 1, max: 5, noNaN: true }),
      priceMax: fc.constantFrom<1 | 2 | 3 | 4>(1, 2, 3, 4),
      includeNoInspection: fc.boolean(),
    },
    { requiredKeys: [] },
  );

  it("property: adding a filter never increases result count", () => {
    fc.assert(
      fc.property(
        fc.array(arbView, { maxLength: 20 }),
        arbFilters,
        fc.integer({ min: 40, max: 100 }),
        (items, f, minHealth) => {
          const base = applyFilters(items, f).items.length;
          const more = applyFilters(items, { ...f, minHealth: Math.max(minHealth, f.minHealth ?? 0) });
          expect(more.items.length).toBeLessThanOrEqual(base);
          expect(applyFilters(items, { ...f, areas: ["cobb"] }).items.length).toBeLessThanOrEqual(
            applyFilters(items, withoutKey(f, "areas")).items.length,
          );
        },
      ),
    );
  });

  it("property: adding priceMax to any filter never increases count", () => {
    fc.assert(
      fc.property(fc.array(arbView, { maxLength: 20 }), arbFilters, (items, f) => {
        const without = applyFilters(items, withoutKey(f, "priceMax")).items.length;
        const withIt = applyFilters(items, f).items.length;
        if (f.priceMax !== undefined) expect(withIt).toBeLessThanOrEqual(without);
        else expect(withIt).toBe(without);
      }),
    );
  });

  it("property: idempotent", () => {
    fc.assert(
      fc.property(fc.array(arbView, { maxLength: 20 }), arbFilters, (items, f) => {
        const once = applyFilters(items, f);
        expect(applyFilters(once.items, f).items).toEqual(once.items);
      }),
    );
  });
});
