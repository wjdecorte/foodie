import { haversineMiles, viewPriceTier } from "./filters";
import type { RatingInfo, RestaurantView, SortKey } from "./types";

/** Bayesian prior: pull small samples toward a typical rating. */
const PRIOR_MEAN = 3.8;
const PRIOR_WEIGHT = 20;

function okRated(v: RestaurantView): RatingInfo[] {
  return [v.google, v.yelp].filter(
    (i): i is RatingInfo => i !== null && i.status === "ok" && i.rating !== null,
  );
}

function blendedScore(v: RestaurantView): number | null {
  const rated = okRated(v);
  if (rated.length === 0) return null;
  let sum = PRIOR_MEAN * PRIOR_WEIGHT;
  let n = PRIOR_WEIGHT;
  for (const i of rated) {
    const c = Math.max(0, i.reviewCount ?? 0);
    sum += (i.rating as number) * c;
    n += c;
  }
  return sum / n;
}

function meanRating(v: RestaurantView): number | null {
  const rated = okRated(v);
  if (rated.length === 0) return null;
  return rated.reduce((s, i) => s + (i.rating as number), 0) / rated.length;
}

/** Compare numbers; null sorts last in either direction. */
function cmp(a: number | null, b: number | null, dir: 1 | -1): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return (a - b) * dir;
}

export function sortRestaurants(
  items: RestaurantView[],
  key: SortKey,
  origin?: { lat: number; lng: number },
): RestaurantView[] {
  let value: (v: RestaurantView) => number | null;
  let dir: 1 | -1 = -1;
  if (key === "health") value = (v) => v.health.average;
  else if (key === "rating") value = meanRating;
  else if (key === "price") {
    value = viewPriceTier;
    dir = 1;
  } else if (key === "distance" && origin) {
    value = (v) => haversineMiles(origin, v.establishment);
    dir = 1;
  } else value = blendedScore;

  return items
    .map((v) => ({ v, s: value(v) }))
    .sort(
      (a, b) =>
        cmp(a.s, b.s, dir) ||
        (a.v.establishment.id < b.v.establishment.id ? -1 : a.v.establishment.id > b.v.establishment.id ? 1 : 0),
    )
    .map((x) => x.v);
}
