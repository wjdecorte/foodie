import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { applyFilters } from "./filters";
import { rating, view } from "../test/fixtures";
import type { Area, Filters } from "./types";

const ids = (r: { items: { establishment: { id: string } }[] }) =>
  r.items.map((i) => i.establishment.id);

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

  it("empty-array filters mean no filter; cuisines match case-insensitively", () => {
    const items = [view("a", { google: rating("google", { cuisines: ["thai"] }) }), view("b")];
    expect(ids(applyFilters(items, { areas: [], cuisines: [] }))).toEqual(["a", "b"]);
    expect(ids(applyFilters(items, { cuisines: ["THAI"] }))).toEqual(["a"]);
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

  const oneOf = <T,>(...xs: T[]) => fc.constantFrom(...xs);
  const arbInfo = (provider: "google" | "yelp") =>
    fc
      .option(
        fc.record({
          rating: fc.option(fc.integer({ min: 20, max: 50 }).map((n) => n / 10), { nil: null }),
          reviewCount: fc.option(fc.integer({ min: 0, max: 200 }), { nil: null }),
          priceTier: fc.option(oneOf<1 | 2 | 3 | 4>(1, 2, 3, 4), { nil: null }),
          cuisines: fc.subarray(["thai", "pizza", "sushi"]),
          status: oneOf<"ok" | "unavailable">("ok", "ok", "unavailable"),
        }),
        { nil: null },
      )
      .map((o) => (o ? rating(provider, o) : null));
  const arbView = fc
    .record({
      id: fc.uuid(),
      area: oneOf<Area | null>("cobb", "forsyth", "dunwoody", null),
      city: oneOf("Roswell", "Marietta", "Cumming"),
      lat: fc.double({ min: 33.5, max: 34.5, noNaN: true }),
      lng: fc.double({ min: -85, max: -84, noNaN: true }),
      avg: fc.option(fc.integer({ min: 40, max: 100 }), { nil: null }),
      google: arbInfo("google"),
      yelp: arbInfo("yelp"),
    })
    .map((r) =>
      view(r.id, {
        est: { area: r.area, city: r.city, lat: r.lat, lng: r.lng },
        health: {
          average: r.avg,
          grade: r.avg === null ? null : r.avg >= 90 ? "A" : r.avg >= 80 ? "B" : r.avg >= 70 ? "C" : "F",
        },
        google: r.google,
        yelp: r.yelp,
      }),
    );
  const tier = oneOf<1 | 2 | 3 | 4>(1, 2, 3, 4);
  const arbAll = fc.record(
    {
      areas: fc.subarray<Area>(["cobb", "forsyth", "dunwoody"]),
      city: oneOf("Roswell", "marietta", "Cumming"),
      near: fc.record({
        lat: fc.double({ min: 33.5, max: 34.5, noNaN: true }),
        lng: fc.double({ min: -85, max: -84, noNaN: true }),
        radiusMi: fc.integer({ min: 0, max: 80 }),
      }),
      bounds: fc.record({
        n: fc.double({ min: 34, max: 34.5, noNaN: true }),
        s: fc.double({ min: 33.5, max: 34, noNaN: true }),
        e: fc.double({ min: -84.5, max: -84, noNaN: true }),
        w: fc.double({ min: -85, max: -84.5, noNaN: true }),
      }),
      cuisines: fc.subarray(["thai", "Pizza", "sushi"]),
      priceMin: tier,
      priceMax: tier,
      includeUnknownPrice: fc.boolean(),
      minGoogle: fc.integer({ min: 20, max: 50 }).map((n) => n / 10),
      minYelp: fc.integer({ min: 20, max: 50 }).map((n) => n / 10),
      minReviews: fc.integer({ min: 0, max: 200 }),
      minHealth: fc.integer({ min: 40, max: 100 }),
      minGrade: oneOf<"A" | "B" | "C" | "F">("A", "B", "C", "F"),
      includeNoInspection: fc.boolean(),
    },
    { requiredKeys: [] },
  );
  // 0-3 constraints per filter set so results are usually neither empty nor total
  const arbSingle: fc.Arbitrary<Filters> = arbAll.chain((all) => {
    const keys = Object.keys(all) as (keyof Filters)[];
    return fc.constantFrom(...keys).map((k) => ({ [k]: all[k] }) as Filters);
  });
  const arbFilters: fc.Arbitrary<Filters> = fc
    .array(arbSingle, { maxLength: 3 })
    .map((parts) => Object.assign({}, ...parts) as Filters);
  const arbItems = fc.array(arbView, { minLength: 5, maxLength: 25 });
  const idSet = (r: { items: { establishment: { id: string } }[] }) => new Set(ids(r));

  it("property: adding a filter never adds results (subset)", () => {
    let narrowed = 0;
    fc.assert(
      fc.property(arbItems, arbFilters, arbFilters, (items, f, extra) => {
        // extra contributes only filters f does not already set (pure addition)
        const added: Filters = { ...f };
        for (const [k, v] of Object.entries(extra)) {
          // includeX flags only widen, so they are not valid "added" filters
          if (k === "includeNoInspection" || k === "includeUnknownPrice") continue;
          if (!(k in f)) Object.assign(added, { [k]: v });
        }
        const base = idSet(applyFilters(items, f));
        const more = idSet(applyFilters(items, added));
        if (more.size < base.size) narrowed++;
        for (const id of more) expect(base.has(id)).toBe(true);
      }),
    );
    expect(narrowed).toBeGreaterThan(5);
  });

  it("property: idempotent", () => {
    let nonEmpty = 0;
    fc.assert(
      fc.property(arbItems, arbFilters, (items, f) => {
        const once = applyFilters(items, f);
        if (once.items.length > 0) nonEmpty++;
        expect(applyFilters(once.items, f).items).toEqual(once.items);
      }),
    );
    expect(nonEmpty).toBeGreaterThan(5);
  });
});
