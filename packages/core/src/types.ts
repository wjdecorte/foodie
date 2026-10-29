export type Area = "cherokee" | "forsyth" | "cobb" | "north-fulton" | "dunwoody";
export type Grade = "A" | "B" | "C" | "F";

export interface Inspection {
  id: string;
  /** ISO date, YYYY-MM-DD */
  inspectedOn: string;
  score: number;
}

export interface HealthSummary {
  average: number | null;
  grade: Grade | null;
  latestScore: number | null;
  latestOn: string | null;
  count: number;
}

export interface Establishment {
  id: string;
  dphId: string;
  name: string;
  address: string;
  city: string;
  county: string;
  area: Area | null;
  lat: number;
  lng: number;
  googlePlaceId: string | null;
  yelpId: string | null;
  matchConfidence: number | null;
  coordsRefreshedAt: string | null;
}

export type PriceTier = 1 | 2 | 3 | 4;

export interface RatingInfo {
  provider: "google" | "yelp";
  rating: number | null;
  reviewCount: number | null;
  priceTier: PriceTier | null;
  cuisines: string[];
  url: string;
  status: "ok" | "unavailable";
}

export interface RestaurantView {
  establishment: Establishment;
  health: HealthSummary;
  google: RatingInfo | null;
  yelp: RatingInfo | null;
}

export interface Filters {
  areas?: Area[];
  city?: string;
  near?: { lat: number; lng: number; radiusMi: number };
  bounds?: { n: number; s: number; e: number; w: number };
  cuisines?: string[];
  priceMin?: PriceTier;
  priceMax?: PriceTier;
  includeUnknownPrice?: boolean;
  minGoogle?: number;
  minYelp?: number;
  minReviews?: number;
  minHealth?: number;
  minGrade?: Grade;
  includeNoInspection?: boolean;
}

export type SortKey = "best" | "health" | "rating" | "distance" | "price";
