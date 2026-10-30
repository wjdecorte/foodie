import { describe, expect, it } from "vitest";
import { CUISINES, cuisineLabel, filterCuisines } from "./cuisines";

describe("cuisines", () => {
  it("labels known slugs and capitalises unknown ones", () => {
    expect(cuisineLabel("italian")).toBe("Italian");
    expect(cuisineLabel("ITALIAN")).toBe("Italian");
    expect(cuisineLabel("ethiopian")).toBe("Ethiopian");
  });
  it("filters by label or slug, case-insensitively", () => {
    expect(filterCuisines("")).toBe(CUISINES);
    expect(filterCuisines("  ")).toBe(CUISINES);
    expect(filterCuisines("ital").map((c) => c.slug)).toEqual(["italian"]);
    expect(filterCuisines("SUSHI").map((c) => c.slug)).toEqual(["japanese"]);
    expect(filterCuisines("zzz")).toEqual([]);
  });
});
