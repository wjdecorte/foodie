import type {
  Filters,
  Grade,
  PriceTier,
  RatingInfo,
  RestaurantView,
} from "./types";

type Provider = "google" | "yelp";

const GRADE_RANK: Record<Grade, number> = { A: 3, B: 2, C: 1, F: 0 };
const EARTH_RADIUS_MI = 3958.8;

export function haversineMiles(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_MI * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function viewCuisines(v: RestaurantView): string[] {
  return [...new Set([...(v.google?.cuisines ?? []), ...(v.yelp?.cuisines ?? [])])];
}

export function viewPriceTier(v: RestaurantView): PriceTier | null {
  return v.google?.priceTier ?? v.yelp?.priceTier ?? null;
}

function okInfo(info: RatingInfo | null): RatingInfo | null {
  return info && info.status === "ok" ? info : null;
}

/**
 * `skipped`: provider listed when at least one item was kept because that
 * provider could not be evaluated. Empty-array filters mean "no filter".
 */
export function applyFilters(
  items: RestaurantView[],
  f: Filters,
): { items: RestaurantView[]; skipped: Provider[] } {
  const skipped = new Set<Provider>();
  const cuisineSet =
    f.cuisines && f.cuisines.length > 0
      ? new Set(f.cuisines.map((c) => c.toLowerCase()))
      : null;
  const city = f.city?.trim().toLowerCase();

  /** true = passes (or cannot be evaluated); records skipped providers. */
  const providerCheck = (
    provider: Provider,
    info: RatingInfo | null,
    test: (i: RatingInfo) => boolean,
  ): boolean => {
    const ok = okInfo(info);
    if (!ok) {
      skipped.add(provider);
      return true;
    }
    return test(ok);
  };

  const passes = (v: RestaurantView): boolean => {
    const e = v.establishment;
    if (f.areas && f.areas.length > 0 && !(e.area !== null && f.areas.includes(e.area))) return false;
    if (city !== undefined && e.city.trim().toLowerCase() !== city) return false;
    if (f.near && haversineMiles(f.near, e) > f.near.radiusMi) return false;
    if (f.bounds) {
      const b = f.bounds;
      if (e.lat > b.n || e.lat < b.s || e.lng > b.e || e.lng < b.w) return false;
    }
    if (cuisineSet && !viewCuisines(v).some((c) => cuisineSet.has(c.toLowerCase()))) return false;
    if (f.priceMin !== undefined || f.priceMax !== undefined) {
      const tier = viewPriceTier(v);
      if (tier === null) {
        if (!f.includeUnknownPrice) return false;
      } else {
        if (f.priceMin !== undefined && tier < f.priceMin) return false;
        if (f.priceMax !== undefined && tier > f.priceMax) return false;
      }
    }
    if (f.minHealth !== undefined || f.minGrade !== undefined) {
      const { average, grade } = v.health;
      if (average === null) {
        if (!f.includeNoInspection) return false;
      } else {
        if (f.minHealth !== undefined && average < f.minHealth) return false;
        if (
          f.minGrade !== undefined &&
          (grade === null || GRADE_RANK[grade] < GRADE_RANK[f.minGrade])
        ) {
          return false;
        }
      }
    }
    const minG = f.minGoogle;
    if (minG !== undefined) {
      if (!providerCheck("google", v.google, (i) => i.rating !== null && i.rating >= minG)) return false;
    }
    const minY = f.minYelp;
    if (minY !== undefined) {
      if (!providerCheck("yelp", v.yelp, (i) => i.rating !== null && i.rating >= minY)) return false;
    }
    const minR = f.minReviews;
    if (minR !== undefined) {
      const hasEnough = (i: RatingInfo) => i.reviewCount !== null && i.reviewCount >= minR;
      const g = providerCheck("google", v.google, hasEnough);
      const y = providerCheck("yelp", v.yelp, hasEnough);
      if (!g || !y) return false;
    }
    return true;
  };

  const out = items.filter(passes);
  const order: Provider[] = ["google", "yelp"];
  return { items: out, skipped: order.filter((p) => skipped.has(p)) };
}
