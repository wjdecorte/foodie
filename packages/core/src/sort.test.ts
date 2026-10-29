import { describe, expect, it } from "vitest";
import { rating, view } from "../test/fixtures";
import { sortRestaurants } from "./sort";

const ids = (xs: { establishment: { id: string } }[]) => xs.map((i) => i.establishment.id);
const g = (r: number | null, n: number | null) =>
  rating("google", { rating: r, reviewCount: n });

describe("sortRestaurants", () => {
  it("best: 80 reviews at 4.5 beats 3 reviews at 5.0; no ratings last", () => {
    const items = [
      view("none", { google: null, yelp: null }),
      view("tiny", { google: g(5, 3), yelp: null }),
      view("solid", { google: g(4.5, 80), yelp: null }),
    ];
    expect(ids(sortRestaurants(items, "best"))).toEqual(["solid", "tiny", "none"]);
  });

  it("best: blends providers; unavailable ignored; no-count rating still ranks above none", () => {
    const items = [
      view("u", { google: rating("google", { status: "unavailable", rating: 5, reviewCount: 500 }), yelp: null }),
      view("nc", { google: g(4, null), yelp: null }),
      view("two", { google: g(4.8, 200), yelp: rating("yelp", { rating: 4.6, reviewCount: 200 }) }),
    ];
    expect(ids(sortRestaurants(items, "best"))).toEqual(["two", "nc", "u"]);
  });

  it("does not mutate input; ties break by id", () => {
    const items = [view("b"), view("a"), view("c")];
    const copy = [...items];
    expect(ids(sortRestaurants(items, "best"))).toEqual(["a", "b", "c"]);
    expect(items).toEqual(copy);
  });

  it("health desc, nulls last", () => {
    const items = [
      view("n", { health: { average: null } }),
      view("lo", { health: { average: 80 } }),
      view("hi", { health: { average: 97 } }),
    ];
    expect(ids(sortRestaurants(items, "health"))).toEqual(["hi", "lo", "n"]);
  });

  it("rating desc by mean of ok providers, nulls last", () => {
    const items = [
      view("none", { google: null, yelp: null }),
      view("mid", { google: g(4, 10), yelp: rating("yelp", { rating: 3, reviewCount: 10 }) }),
      view("top", { google: g(4.9, 1), yelp: null }),
    ];
    expect(ids(sortRestaurants(items, "rating"))).toEqual(["top", "mid", "none"]);
  });

  it("distance asc from origin; without origin behaves like best", () => {
    const items = [
      view("far", { est: { lat: 35, lng: -84 }, google: g(5, 500) }),
      view("near", { est: { lat: 34.01, lng: -84.3 }, google: g(3, 5) }),
    ];
    expect(ids(sortRestaurants(items, "distance", { lat: 34, lng: -84.3 }))).toEqual(["near", "far"]);
    expect(ids(sortRestaurants(items, "distance"))).toEqual(["far", "near"]);
  });

  it("price asc, unknown last", () => {
    const items = [
      view("unk", { google: null, yelp: null }),
      view("p3", { google: rating("google", { priceTier: 3 }), yelp: null }),
      view("p1", { google: null, yelp: rating("yelp", { priceTier: 1 }) }),
    ];
    expect(ids(sortRestaurants(items, "price"))).toEqual(["p1", "p3", "unk"]);
  });
});
