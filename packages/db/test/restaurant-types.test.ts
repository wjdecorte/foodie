import { describe, expect, it } from "vitest";
import { isRestaurantLike } from "../src/restaurant-types.ts";

describe("isRestaurantLike", () => {
  it.each([
    ["Food Service", "Joe's Diner"],
    ["food service", "Schoolhouse Cafe"], // substring only: kept
    ["Food Service", "Old Mill Hospitality Grill"],
    ["Food Service", "Nursery Road Pizza"],
    ["Food Service", "Academy Sports Grill"], // bare "academy" is not enough
    ["Food Service", "Preschooler's Pizza"],
    ["Food Service", "Daycare Dan's"] ,
  ])("keeps %s / %s unless named", (type, name) => {
    // only the Daycare Dan's row is excluded (whole-word daycare); see below
    expect(isRestaurantLike(type, name)).toBe(name !== "Daycare Dan's");
  });

  it.each([
    "COLUMBIA HIGH SCHOOL",
    "Dunwoody Elementary",
    "Northside Hospital Cafe",
    "Sunrise Nursing & Rehab",
    "Brookdale Assisted Living",
    "Little Stars Day Care",
    "Tiny Tots Child Care",
    "Happy Childcare Center",
    "Atlanta Preparatory Academy",
    "Pinecrest Charter Academy",
    "Little Lambs Preschool",
    "Bright Pre-School",
    "Kids Kindergarten Academy Cafe",
    "Fulton County Schools Nutrition",
    "The Old School Bar", // documented over-match: whole word SCHOOL
  ])("excludes institution name %s", (name) => {
    expect(isRestaurantLike("Food Service", name)).toBe(false);
  });

  it.each(["Temporary Food Service", "Mobile Food Unit", "Pushcart", "Vending", "", "Food Service Plan Review"])(
    "rejects permit type %j",
    (type) => {
      expect(isRestaurantLike(type, "Joe's Diner")).toBe(false);
    },
  );
});
