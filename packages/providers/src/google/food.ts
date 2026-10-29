/**
 * Is a Google place a food-service business we should attach to a DPH food-service permit?
 *
 * Rules, in order:
 *  1. A primary type in HARD_EXCLUDED (school, hospital, lodging, ...) is never food, even if
 *     a secondary type is a restaurant (DPH inspects school cafeterias and hotel kitchens; the
 *     place we want for those is the separately-listed restaurant, whose primary type is food).
 *  2. Any STRONG type (the allowlist below, or any `*_restaurant`) => true, even when a store
 *     type is also present (a supermarket with a `cafe` type counts).
 *  3. Any SOFT_EXCLUDED type (grocery, convenience store, gas station, school, ...) => false:
 *     these sell food but are not restaurants. Google tags them with the generic `food` type.
 *  4. The bare generic `food` type, with nothing excluding it => true.
 */
const STRONG = new Set([
  "restaurant",
  "cafe",
  "coffee_shop",
  "bakery",
  "bar",
  "bar_and_grill",
  "pub",
  "wine_bar",
  "meal_takeaway",
  "meal_delivery",
  "fast_food_restaurant",
  "sandwich_shop",
  "ice_cream_shop",
  "pizza_restaurant",
  "deli",
  "donut_shop",
  "bagel_shop",
  "juice_shop",
  "dessert_shop",
  "tea_house",
  "food_court",
  "cafeteria",
  "brewery",
  "brewpub",
  "snack_bar",
]);

const HARD_EXCLUDED = new Set([
  "school",
  "primary_school",
  "secondary_school",
  "preschool",
  "university",
  "child_care_agency",
  "hospital",
  "lodging",
  "hotel",
  "motel",
  "resort_hotel",
  "extended_stay_hotel",
  "nursing_home",
]);

const SOFT_EXCLUDED = new Set([
  ...HARD_EXCLUDED,
  "grocery_store",
  "supermarket",
  "convenience_store",
  "gas_station",
  "store",
  "liquor_store",
  "warehouse_store",
  "department_store",
  "discount_store",
  "wholesaler",
  "food_store",
]);

export function isFoodPlace(c: { types: string[]; primaryType: string | null }): boolean {
  const all = c.primaryType ? [c.primaryType, ...c.types] : c.types;
  if (c.primaryType && HARD_EXCLUDED.has(c.primaryType)) return false;
  if (all.some((t) => STRONG.has(t) || t.endsWith("_restaurant"))) return true;
  if (all.some((t) => SOFT_EXCLUDED.has(t))) return false;
  return all.includes("food");
}
