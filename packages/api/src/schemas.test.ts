import { describe, expect, it } from "vitest";
import { parseQuery, DEFAULT_LIMIT, MAX_LIMIT } from "./schemas";

const ok = (raw: Record<string, string>) => {
  const r = parseQuery(raw);
  if (!r.ok) throw new Error(`expected ok: ${JSON.stringify(r.issues)}`);
  return r.value;
};

describe("parseQuery", () => {
  it("applies defaults", () => {
    const v = ok({});
    expect(v).toMatchObject({ sort: "best", limit: DEFAULT_LIMIT, filters: {}, exclude: [] });
    expect(v.cursor).toBeUndefined();
  });

  it("parses every filter", () => {
    const v = ok({
      areas: "cobb,forsyth",
      city: "Marietta",
      near: "34.1,-84.2,5",
      bounds: "35,34,-84,-85",
      cuisines: "thai, pizza",
      priceMin: "2",
      priceMax: "3",
      includeUnknownPrice: "true",
      minGoogle: "4.5",
      minReviews: "10",
      minHealth: "90",
      minGrade: "B",
      includeNoInspection: "false",
      sort: "health",
      exclude: "a,b",
    });
    expect(v.filters).toEqual({
      areas: ["cobb", "forsyth"],
      city: "Marietta",
      near: { lat: 34.1, lng: -84.2, radiusMi: 5 },
      bounds: { n: 35, s: 34, e: -84, w: -85 },
      cuisines: ["thai", "pizza"],
      priceMin: 2,
      priceMax: 3,
      includeUnknownPrice: true,
      minGoogle: 4.5,
      minReviews: 10,
      minHealth: 90,
      minGrade: "B",
      includeNoInspection: false,
    });
    expect(v.sort).toBe("health");
    expect(v.exclude).toEqual(["a", "b"]);
  });

  it("treats empty strings as absent and ignores unknown params", () => {
    const v = ok({ areas: "", cuisines: "", city: "", minGoogle: "", cursor: "", minYelp: "5", whatever: "x" });
    expect(v.filters).toEqual({});
    expect(v.cursor).toBeUndefined();
  });

  it("clamps limit", () => {
    expect(ok({ limit: "0" }).limit).toBe(1);
    expect(ok({ limit: "-5" }).limit).toBe(1);
    expect(ok({ limit: "999" }).limit).toBe(MAX_LIMIT);
    expect(ok({ limit: "7" }).limit).toBe(7);
  });

  it.each([
    ["areas", "mars"],
    ["near", "1,2"],
    ["near", "91,0,5"],
    ["near", "1,2,0"],
    ["bounds", "1,2,3"],
    ["bounds", "1,2,3,4"], // n < s
    ["priceMin", "0"],
    ["priceMax", "5"],
    ["priceMin", "1.5"],
    ["includeUnknownPrice", "yes"],
    ["minGoogle", "5.1"],
    ["minGoogle", "abc"],
    ["minReviews", "-1"],
    ["minHealth", "101"],
    ["minGrade", "D"],
    ["sort", "bogus"],
    ["limit", "abc"],
  ])("rejects %s=%s", (k, v) => {
    const r = parseQuery({ [k]: v });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.issues.length).toBeGreaterThan(0);
      expect(r.issues[0]).toHaveProperty("path");
      expect(r.issues[0]).toHaveProperty("message");
    }
  });
});
