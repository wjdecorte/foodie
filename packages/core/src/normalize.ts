/** Ordered keyword -> tag rules; a raw category may match several tags. */
const RULES: ReadonlyArray<readonly [string | RegExp, string]> = [
  [/(?<!latin |south |central )\bamerican\b/, "american"],
  ["barbecue", "barbecue"],
  ["bbq", "barbecue"],
  ["burger", "burger"],
  ["chinese", "chinese"],
  ["dim sum", "chinese"],
  ["coffee", "coffee"],
  [/\bcafes?\b/, "coffee"],
  [/\bdeli(catessen)?s?\b/, "deli"],
  ["sandwich", "deli"],
  ["dessert", "dessert"],
  ["ice cream", "dessert"],
  ["bakery", "dessert"],
  ["indian", "indian"],
  ["italian", "italian"],
  ["japanese", "japanese"],
  ["sushi", "japanese"],
  ["ramen", "japanese"],
  ["korean", "korean"],
  ["mediterranean", "mediterranean"],
  ["greek", "mediterranean"],
  ["mexican", "mexican"],
  ["taco", "mexican"],
  ["pizza", "pizza"],
  ["seafood", "seafood"],
  ["steak", "steakhouse"],
  ["thai", "thai"],
  ["vegetarian", "vegetarian"],
  ["vegan", "vegetarian"],
  ["vietnamese", "vietnamese"],
  [/\bwings?\b/, "wings"],
];

export function normalizeCuisine(raw: string[]): string[] {
  const tags = new Set<string>();
  for (const r of raw) {
    const s = r.trim().toLowerCase().replace(/_/g, " ");
    for (const [kw, tag] of RULES) if (typeof kw === "string" ? s.includes(kw) : kw.test(s)) tags.add(tag);
  }
  if (tags.size === 0) tags.add("other");
  return [...tags].sort();
}

const GOOGLE_PRICE: Record<string, 1 | 2 | 3 | 4> = {
  PRICE_LEVEL_INEXPENSIVE: 1,
  PRICE_LEVEL_MODERATE: 2,
  PRICE_LEVEL_EXPENSIVE: 3,
  PRICE_LEVEL_VERY_EXPENSIVE: 4,
};

export function normalizePrice(googleLevel: string | null, yelpPrice: string | null): 1 | 2 | 3 | 4 | null {
  if (googleLevel !== null && Object.hasOwn(GOOGLE_PRICE, googleLevel)) return GOOGLE_PRICE[googleLevel]!;
  if (yelpPrice !== null && /^\${1,4}$/.test(yelpPrice)) return yelpPrice.length as 1 | 2 | 3 | 4;
  return null;
}
