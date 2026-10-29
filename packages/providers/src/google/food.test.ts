import { describe, expect, it } from "vitest";
import { isFoodPlace } from "./food";

const t = (types: string[], primaryType: string | null = null) => ({ types, primaryType });

describe("isFoodPlace", () => {
  it.each([
    [["restaurant", "food", "point_of_interest", "establishment"], "restaurant"],
    [["italian_restaurant", "food", "establishment"], "italian_restaurant"],
    [["cafe", "food", "store"], "cafe"],
    [["coffee_shop", "cafe"], "coffee_shop"],
    [["bakery", "food", "store"], "bakery"],
    [["bar", "point_of_interest"], "bar"],
    [["bar_and_grill", "bar"], "bar_and_grill"],
    [["pub"], "pub"],
    [["meal_takeaway", "food"], null],
    [["fast_food_restaurant", "restaurant"], "fast_food_restaurant"],
    [["sandwich_shop", "food"], "sandwich_shop"],
    [["ice_cream_shop", "food"], "ice_cream_shop"],
    [["pizza_restaurant", "restaurant"], "pizza_restaurant"],
    [["some_new_cuisine_restaurant"], null],
    [["food", "point_of_interest", "establishment"], null],
  ])("accepts %j", (types, primary) => {
    expect(isFoodPlace(t(types, primary))).toBe(true);
  });

  it.each([
    [["school", "point_of_interest", "establishment"], "school"],
    [["primary_school", "school"], "primary_school"],
    [["hospital", "health"], "hospital"],
    [["lodging", "point_of_interest"], "lodging"],
    [["hotel", "lodging"], "hotel"],
    [["grocery_store", "supermarket", "food", "store"], "supermarket"],
    [["convenience_store", "food", "store"], "convenience_store"],
    [["gas_station", "food", "convenience_store"], "gas_station"],
    [["store", "establishment"], null],
    [[], null],
  ])("rejects %j", (types, primary) => {
    expect(isFoodPlace(t(types, primary))).toBe(false);
  });

  it("accepts a store that also has a restaurant type", () => {
    expect(isFoodPlace(t(["supermarket", "grocery_store", "cafe", "food"], "supermarket"))).toBe(true);
    expect(isFoodPlace(t(["gas_station", "fast_food_restaurant"], "gas_station"))).toBe(true);
  });

  it("rejects a school/hospital/lodging primary type even with a restaurant secondary type", () => {
    expect(isFoodPlace(t(["school", "restaurant"], "school"))).toBe(false);
    expect(isFoodPlace(t(["lodging", "restaurant"], "lodging"))).toBe(false);
  });

  it("looks at primaryType as well as types", () => {
    expect(isFoodPlace(t([], "cafe"))).toBe(true);
    expect(isFoodPlace(t(["establishment"], "thai_restaurant"))).toBe(true);
  });
});
