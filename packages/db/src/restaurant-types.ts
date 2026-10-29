// Which DPH records the ingest keeps.
//
// 1. Permit type. The adapter only ever queries permitType "Food Service" (the only type
//    seen in all captured fixtures), so that is the single allowed type. Temporary,
//    mobile, pushcart, vending, plan-review etc. are different permit types and never match.
// 2. Name exclusion. Schools, hospitals, nursing homes and child care also hold "Food
//    Service" permits. We drop the obvious ones by WHOLE-WORD name match, case-insensitive:
//    school(s), preschool/pre-school, kindergarten, elementary, hospital, nursing, assisted living, day care/daycare,
//    child care/childcare, and "<charter|preparatory|prep|christian|montessori|
//    international> academy" (bare "academy" is NOT excluded).
//    Substrings do not match: "Schoolhouse Cafe" is kept. Known over-match: "The Old School
//    Bar" is dropped (whole word). Real filtering of non-restaurants happens in Task 10,
//    which requires a food-related Google primary type.

export const RESTAURANT_TYPES: ReadonlySet<string> = new Set(["food service"]);

export const INSTITUTION_NAME_RE =
  /\b(?:schools?|pre-?school|kindergarten|elementary|hospital|nursing|assisted\s+living|day\s?care|child\s?care|(?:charter|preparatory|prep|christian|montessori|international)\s+academy)\b/i;

export function isRestaurantLike(permitType: string, name: string): boolean {
  return RESTAURANT_TYPES.has(permitType.trim().toLowerCase()) && !INSTITUTION_NAME_RE.test(name);
}
