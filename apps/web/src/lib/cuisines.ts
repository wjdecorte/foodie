/**
 * The cuisine vocabulary the browse page offers: the tags core's `normalizeCuisine` can produce
 * (packages/core/src/normalize.ts), which is what `establishment_cuisine` stores. Order is the
 * order shown in the picker.
 */
export const CUISINES: ReadonlyArray<{ slug: string; label: string }> = [
  { slug: "american", label: "American" },
  { slug: "barbecue", label: "Barbecue" },
  { slug: "burger", label: "Burgers" },
  { slug: "chinese", label: "Chinese" },
  { slug: "coffee", label: "Coffee and cafes" },
  { slug: "deli", label: "Deli and sandwiches" },
  { slug: "dessert", label: "Desserts and bakeries" },
  { slug: "indian", label: "Indian" },
  { slug: "italian", label: "Italian" },
  { slug: "japanese", label: "Japanese and sushi" },
  { slug: "korean", label: "Korean" },
  { slug: "mediterranean", label: "Mediterranean" },
  { slug: "mexican", label: "Mexican" },
  { slug: "pizza", label: "Pizza" },
  { slug: "seafood", label: "Seafood" },
  { slug: "steakhouse", label: "Steakhouse" },
  { slug: "thai", label: "Thai" },
  { slug: "vegetarian", label: "Vegetarian and vegan" },
  { slug: "vietnamese", label: "Vietnamese" },
  { slug: "wings", label: "Wings" },
  { slug: "other", label: "Other" },
];

const BY_SLUG = new Map(CUISINES.map((c) => [c.slug, c.label]));

/** Display label for a slug; unknown slugs (hand-edited URLs) are capitalised as they are. */
export function cuisineLabel(slug: string): string {
  return BY_SLUG.get(slug.toLowerCase()) ?? slug.charAt(0).toUpperCase() + slug.slice(1);
}

/** Case-insensitive substring match on label or slug. */
export function filterCuisines(query: string): ReadonlyArray<{ slug: string; label: string }> {
  const q = query.trim().toLowerCase();
  if (q === "") return CUISINES;
  return CUISINES.filter((c) => c.label.toLowerCase().includes(q) || c.slug.includes(q));
}
