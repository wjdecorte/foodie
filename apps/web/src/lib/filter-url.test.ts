import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Filters } from "@askkevin/core";
import {
  activeFilterLabels,
  apiQueryString,
  browseQueryString,
  browseStateFromSearchParams,
  applyMapArea,
  clearFilter,
  clearMapArea,
  joinList,
  mapAreaDrops,
  nextPriceRange,
  toggleCuisine,
  filtersToSearchParams,
  roundCoord,
  searchParamsToFilters,
  sortFromSearchParams,
} from "./filter-url";

const AREAS = ["cherokee", "forsyth", "cobb", "north-fulton", "dunwoody"] as const;
const slug = fc.stringMatching(/^[a-z0-9][a-z0-9-]{0,11}$/);

/** Arbitrary Filters in the API's accepted domains. `near` is covered by its own tests. */
const filtersArb: fc.Arbitrary<Filters> = fc
  .record(
    {
      areas: fc.uniqueArray(fc.constantFrom(...AREAS), { minLength: 1, maxLength: 5 }),
      city: fc.string({ minLength: 1, maxLength: 20 }).filter((s) => s.trim() === s && s.length > 0),
      bounds: fc
        .tuple(
          fc.integer({ min: -90_000, max: 90_000 }),
          fc.integer({ min: -90_000, max: 90_000 }),
          fc.integer({ min: -180_000, max: 180_000 }),
          fc.integer({ min: -180_000, max: 180_000 }),
        )
        .map(([a, b, e, w]) => ({ n: Math.max(a, b) / 1000, s: Math.min(a, b) / 1000, e: e / 1000, w: w / 1000 })),
      cuisines: fc.uniqueArray(slug, { minLength: 1, maxLength: 5 }),
      priceMin: fc.constantFrom(1, 2, 3, 4),
      priceMax: fc.constantFrom(1, 2, 3, 4),
      includeUnknownPrice: fc.boolean(),
      minGoogle: fc.integer({ min: 0, max: 50 }).map((n) => n / 10),
      minReviews: fc.integer({ min: 0, max: 100_000 }),
      minHealth: fc.integer({ min: 0, max: 100 }),
      minGrade: fc.constantFrom("A", "B", "C", "F"),
      includeNoInspection: fc.boolean(),
    },
    { requiredKeys: [] },
  )
  .map((f) => f as Filters);

describe("filtersToSearchParams / searchParamsToFilters", () => {
  it("round-trips any Filters losslessly (property)", () => {
    fc.assert(
      fc.property(filtersArb, (f) => {
        expect(searchParamsToFilters(filtersToSearchParams(f))).toEqual(f);
      }),
      { numRuns: 300 },
    );
  });

  it("survives a trip through a query string", () => {
    fc.assert(
      fc.property(filtersArb, (f) => {
        const qs = filtersToSearchParams(f).toString();
        expect(searchParamsToFilters(new URLSearchParams(qs))).toEqual(f);
      }),
      { numRuns: 200 },
    );
  });

  it("is canonical: stable key order, defaults omitted", () => {
    const f: Filters = {
      minGrade: "A",
      cuisines: ["italian", "thai"],
      priceMax: 2,
      priceMin: 2,
      areas: ["cobb", "forsyth"],
      includeNoInspection: false,
    };
    expect(filtersToSearchParams(f).toString()).toBe(
      "areas=cobb%2Cforsyth&cuisines=italian%2Cthai&priceMin=2&priceMax=2&minGrade=A&includeNoInspection=false",
    );
    expect(filtersToSearchParams({}).toString()).toBe("");
    expect(filtersToSearchParams({ areas: [], cuisines: [], city: "" }).toString()).toBe("");
  });

  it("uses the API contract for near and bounds", () => {
    const f: Filters = {
      near: { lat: 34.07, lng: -84.29, radiusMi: 5 },
      bounds: { n: 34.2, s: 34.0, e: -84.1, w: -84.4 },
    };
    const p = filtersToSearchParams(f);
    expect(p.get("near")).toBe("34.07,-84.29,5");
    expect(p.get("bounds")).toBe("34.2,34,-84.1,-84.4");
    expect(searchParamsToFilters(p)).toEqual(f);
  });

  it("drops invalid and unknown params without throwing", () => {
    const p = new URLSearchParams(
      "areas=mars,cobb&priceMin=9&priceMax=x&minGoogle=7&minReviews=-3&minReviews=2.5&minHealth=abc&minGrade=Z" +
        "&includeUnknownPrice=maybe&includeNoInspection=&near=1,2&bounds=1,2,3&bounds=1&city=%20&cuisines=,,&minYelp=4&zzz=1",
    );
    expect(searchParamsToFilters(p)).toEqual({ areas: ["cobb"] });
  });

  it("drops out-of-range near/bounds and inverted bounds", () => {
    expect(searchParamsToFilters(new URLSearchParams("near=95,0,5"))).toEqual({});
    expect(searchParamsToFilters(new URLSearchParams("near=34,-84,0"))).toEqual({});
    expect(searchParamsToFilters(new URLSearchParams("near=34,-84,501"))).toEqual({});
    expect(searchParamsToFilters(new URLSearchParams("bounds=10,20,30,40"))).toEqual({});
    expect(searchParamsToFilters(new URLSearchParams("bounds=95,0,0,0"))).toEqual({});
  });

  it("accepts the API's case-insensitive enums and booleans", () => {
    const p = new URLSearchParams("areas=COBB,North-Fulton&minGrade=b&includeUnknownPrice=TRUE&priceMin=%2B2");
    expect(searchParamsToFilters(p)).toEqual({
      areas: ["cobb", "north-fulton"],
      minGrade: "B",
      includeUnknownPrice: true,
      priceMin: 2,
    });
  });

  it("never throws on arbitrary input (property)", () => {
    fc.assert(
      fc.property(fc.string(), (qs) => {
        expect(() => searchParamsToFilters(new URLSearchParams(qs))).not.toThrow();
      }),
      { numRuns: 200 },
    );
  });
});

describe("sortFromSearchParams", () => {
  it("defaults to best and parses the API's sort keys", () => {
    expect(sortFromSearchParams(new URLSearchParams(""))).toBe("best");
    expect(sortFromSearchParams(new URLSearchParams("sort=rating"))).toBe("rating");
    expect(sortFromSearchParams(new URLSearchParams("sort=DISTANCE"))).toBe("distance");
    expect(sortFromSearchParams(new URLSearchParams("sort=bogus"))).toBe("best");
  });
});

describe("browse state", () => {
  it("round-trips filters, sort and nearme; the default sort is omitted", () => {
    const state = {
      filters: { areas: ["cobb"], cuisines: ["italian"], priceMin: 2, priceMax: 2, minGrade: "A" } as Filters,
      sort: "rating" as const,
      nearMe: { radiusMi: 5 },
    };
    const qs = browseQueryString(state);
    expect(qs).toBe("areas=cobb&cuisines=italian&priceMin=2&priceMax=2&minGrade=A&nearme=5&sort=rating");
    expect(browseStateFromSearchParams(new URLSearchParams(qs))).toEqual(state);
    expect(browseQueryString({ filters: {}, sort: "best", nearMe: null })).toBe("");
  });

  it("never reads coordinates from the URL (privacy)", () => {
    const s = browseStateFromSearchParams(new URLSearchParams("near=34.07,-84.29,5&nearme=bogus"));
    expect(s.filters.near).toBeUndefined();
    expect(s.nearMe).toBeNull();
  });

  it("never writes coordinates into the URL, even if the filters carry near", () => {
    const qs = browseQueryString({
      filters: { near: { lat: 34.0712, lng: -84.2933, radiusMi: 3 } },
      sort: "best",
      nearMe: { radiusMi: 3 },
    });
    expect(qs).toBe("nearme=3");
    expect(qs).not.toMatch(/34|84/);
  });

  it("builds the API query with rounded coordinates merged in", () => {
    const qs = apiQueryString(
      { filters: { areas: ["cobb"] }, sort: "best", nearMe: { radiusMi: 5 } },
      { lat: 34.07123, lng: -84.29876 },
      { cursor: "abc", limit: 20 },
    );
    const p = new URLSearchParams(qs);
    expect(p.get("near")).toBe("34.07,-84.3,5");
    expect(p.get("areas")).toBe("cobb");
    expect(p.get("cursor")).toBe("abc");
    expect(p.get("limit")).toBe("20");
    expect(p.has("sort")).toBe(false);
  });

  it("omits near when near-me is on but no coordinates are known", () => {
    const qs = apiQueryString({ filters: {}, sort: "health", nearMe: { radiusMi: 5 } }, null);
    expect(qs).toBe("sort=health");
  });

  it("rounds coordinates to 2 decimals", () => {
    expect(roundCoord(34.0749)).toBe(34.07);
    expect(roundCoord(-84.296)).toBe(-84.3);
  });
});

describe("activeFilterLabels", () => {
  it("lists one label per active control", () => {
    expect(activeFilterLabels({ filters: {}, sort: "best", nearMe: null })).toEqual([]);
    const labels = activeFilterLabels({
      filters: {
        areas: ["cobb"],
        cuisines: ["italian", "thai"],
        priceMin: 2,
        priceMax: 3,
        minGoogle: 4,
        minReviews: 100,
        minGrade: "A",
        includeNoInspection: true,
        includeUnknownPrice: true,
      },
      sort: "best",
      nearMe: { radiusMi: 5 },
    });
    expect(labels).toEqual(["Area", "Cuisine", "Price", "Google rating", "Reviews", "Health grade", "Near me"]);
  });

  it("does not count the include-* checkboxes alone", () => {
    expect(
      activeFilterLabels({ filters: { includeNoInspection: true, includeUnknownPrice: true }, sort: "best", nearMe: null }),
    ).toEqual([]);
  });
});

describe("clearFilter", () => {
  const full: Parameters<typeof clearFilter>[0] = {
    filters: {
      areas: ["cobb"],
      cuisines: ["italian"],
      priceMin: 2,
      priceMax: 3,
      includeUnknownPrice: true,
      minGoogle: 4,
      minReviews: 25,
      minHealth: 80,
      minGrade: "B",
      includeNoInspection: true,
    },
    sort: "rating",
    nearMe: { radiusMi: 5 },
  };

  it("clears one control, including its qualifying checkbox, and keeps the rest", () => {
    expect(clearFilter(full, "Price").filters).toEqual({
      areas: ["cobb"],
      cuisines: ["italian"],
      minGoogle: 4,
      minReviews: 25,
      minHealth: 80,
      minGrade: "B",
      includeNoInspection: true,
    });
    expect(clearFilter(full, "Health grade").filters.includeNoInspection).toBeUndefined();
    expect(clearFilter(full, "Health grade").filters.minGrade).toBeUndefined();
    expect(clearFilter(full, "Health grade").filters.minHealth).toBeUndefined();
    expect(clearFilter(full, "Near me").nearMe).toBeNull();
    expect(clearFilter(full, "Area").filters.areas).toBeUndefined();
    expect(clearFilter(full, "Cuisine").filters.cuisines).toBeUndefined();
    expect(clearFilter(full, "Google rating").filters.minGoogle).toBeUndefined();
    expect(clearFilter(full, "Reviews").filters.minReviews).toBeUndefined();
    expect(clearFilter(full, "Reviews").sort).toBe("rating");
  });

  it("clearing every active label leaves no active filters", () => {
    let s = full;
    for (const l of activeFilterLabels(full)) s = clearFilter(s, l);
    expect(activeFilterLabels(s)).toEqual([]);
    expect(s.filters).toEqual({});
  });
});

describe("toggleCuisine", () => {
  it("adds and removes slugs, keeping the list sorted so URLs are canonical", () => {
    expect(toggleCuisine(undefined, "thai")).toEqual(["thai"]);
    expect(toggleCuisine(["thai"], "italian")).toEqual(["italian", "thai"]);
    expect(toggleCuisine(["italian", "thai"], "italian")).toEqual(["thai"]);
    expect(toggleCuisine(["thai"], "thai")).toBeUndefined();
  });
});

describe("nextPriceRange", () => {
  it("starts a range, extends it, narrows it, and clears it", () => {
    expect(nextPriceRange({}, 2)).toEqual({ priceMin: 2, priceMax: 2 });
    expect(nextPriceRange({ priceMin: 2, priceMax: 2 }, 4)).toEqual({ priceMin: 2, priceMax: 4 });
    expect(nextPriceRange({ priceMin: 2, priceMax: 2 }, 1)).toEqual({ priceMin: 1, priceMax: 2 });
    expect(nextPriceRange({ priceMin: 1, priceMax: 4 }, 3)).toEqual({ priceMin: 3, priceMax: 3 });
    expect(nextPriceRange({ priceMin: 3, priceMax: 3 }, 3)).toEqual({});
  });

  it("treats a half-open range as min=max", () => {
    expect(nextPriceRange({ priceMin: 2 }, 3)).toEqual({ priceMin: 2, priceMax: 3 });
    expect(nextPriceRange({ priceMax: 3 }, 1)).toEqual({ priceMin: 1, priceMax: 3 });
  });
});

describe("map area (bounds)", () => {
  const box = { n: 34.1, s: 33.9, e: -84.1, w: -84.5 };
  it("applyMapArea sets bounds and drops the filters that would conflict with it", () => {
    const state = {
      filters: { areas: ["cobb" as const], city: "Marietta", cuisines: ["thai"], minGoogle: 4 },
      sort: "rating" as const,
      nearMe: { radiusMi: 5 },
    };
    const next = applyMapArea(state, box);
    expect(next.filters).toEqual({ cuisines: ["thai"], minGoogle: 4, bounds: box });
    expect(next.nearMe).toBeNull();
    expect(next.sort).toBe("rating");
  });
  it("produces the canonical n,s,e,w query and never any other coordinate", () => {
    const qs = browseQueryString(applyMapArea({ filters: {}, sort: "best", nearMe: null }, box));
    expect(qs).toBe("bounds=34.1%2C33.9%2C-84.1%2C-84.5");
  });
  it("clearMapArea removes only the bounds", () => {
    const next = clearMapArea({ filters: { bounds: box, cuisines: ["thai"] }, sort: "best", nearMe: null });
    expect(next.filters).toEqual({ cuisines: ["thai"] });
  });
});

describe("map area announcements", () => {
  it("names only what Search this area actually replaces", () => {
    expect(mapAreaDrops({ filters: {}, sort: "best", nearMe: null })).toEqual([]);
    expect(mapAreaDrops({ filters: { areas: ["cobb"] }, sort: "best", nearMe: null })).toEqual(["Area"]);
    expect(mapAreaDrops({ filters: { areas: ["cobb"], city: "Marietta" }, sort: "best", nearMe: { radiusMi: 5 } })).toEqual(["Area", "City", "Near me"]);
    expect(mapAreaDrops({ filters: { city: "  " }, sort: "best", nearMe: null })).toEqual([]);
  });
  it("joins a list in prose", () => {
    expect(joinList([])).toBe("");
    expect(joinList(["Area"])).toBe("Area");
    expect(joinList(["Area", "Near me"])).toBe("Area and Near me");
    expect(joinList(["Area", "City", "Near me"])).toBe("Area, City and Near me");
  });
});
