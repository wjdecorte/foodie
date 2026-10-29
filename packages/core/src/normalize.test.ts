import { describe, expect, it } from "vitest";
import { normalizeCuisine, normalizePrice } from "./normalize";

describe("normalizeCuisine", () => {
  it("maps provider categories, deduped and sorted", () => {
    expect(normalizeCuisine(["Italian Restaurant", "Pizza Place"])).toEqual(["italian", "pizza"]);
    expect(normalizeCuisine(["pizza", "Pizza Place", "italian_restaurant"])).toEqual(["italian", "pizza"]);
  });
  it("maps aliases", () => {
    expect(normalizeCuisine(["bbq"])).toEqual(["barbecue"]);
    expect(normalizeCuisine(["sushi", "ramen"])).toEqual(["japanese"]);
    expect(normalizeCuisine(["hamburgers", "Coffee & Tea"])).toEqual(["burger", "coffee"]);
  });
  it("falls back to other", () => {
    expect(normalizeCuisine(["Bowling Alley"])).toEqual(["other"]);
    expect(normalizeCuisine([])).toEqual(["other"]);
    expect(normalizeCuisine(["  "])).toEqual(["other"]);
  });
});

describe("normalizePrice", () => {
  it("maps google levels", () => {
    expect(normalizePrice("PRICE_LEVEL_INEXPENSIVE", null)).toBe(1);
    expect(normalizePrice("PRICE_LEVEL_MODERATE", null)).toBe(2);
    expect(normalizePrice("PRICE_LEVEL_EXPENSIVE", null)).toBe(3);
    expect(normalizePrice("PRICE_LEVEL_VERY_EXPENSIVE", null)).toBe(4);
  });
  it("maps yelp", () => {
    expect(normalizePrice(null, "$")).toBe(1);
    expect(normalizePrice(null, "$$$")).toBe(3);
    expect(normalizePrice(null, "$$$$")).toBe(4);
  });
  it("google wins", () => {
    expect(normalizePrice("PRICE_LEVEL_MODERATE", "$$$$")).toBe(2);
  });
  it("falls through unusable google to yelp", () => {
    expect(normalizePrice("PRICE_LEVEL_FREE", "$$")).toBe(2);
  });
  it("null when none or unknown", () => {
    expect(normalizePrice(null, null)).toBeNull();
    expect(normalizePrice("PRICE_LEVEL_UNSPECIFIED", "")).toBeNull();
    expect(normalizePrice("bogus", "$$$$$")).toBeNull();
  });
});
