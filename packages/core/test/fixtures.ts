import type { HealthSummary, RatingInfo, RestaurantView } from "../src/types";

export function rating(
  provider: "google" | "yelp",
  over: Partial<RatingInfo> = {},
): RatingInfo {
  return {
    provider,
    rating: 4,
    reviewCount: 100,
    priceTier: 2,
    cuisines: [],
    url: "https://x",
    status: "ok",
    ...over,
  };
}

export function view(
  id: string,
  over: {
    est?: Partial<RestaurantView["establishment"]>;
    health?: Partial<HealthSummary>;
    google?: RatingInfo | null;
    yelp?: RatingInfo | null;
  } = {},
): RestaurantView {
  return {
    establishment: {
      id,
      dphId: id,
      name: id,
      address: "1 Main",
      city: "Roswell",
      county: "Fulton",
      area: "north-fulton",
      lat: 34.0,
      lng: -84.3,
      googlePlaceId: null,
      yelpId: null,
      matchConfidence: null,
      coordsRefreshedAt: null,
      ...over.est,
    },
    health: {
      average: 95,
      grade: "A",
      latestScore: 95,
      latestOn: "2026-01-01",
      count: 3,
      ...over.health,
    },
    google: over.google === undefined ? rating("google") : over.google,
    yelp: over.yelp === undefined ? rating("yelp") : over.yelp,
  };
}
