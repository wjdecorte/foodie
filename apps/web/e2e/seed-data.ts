import type { Area } from "@askkevin/core";
import { fakeRatingFor } from "@askkevin/api/e2e-support";

/*
 * SYNTHETIC DATA. Every restaurant below is invented for the e2e suite: the names are made up
 * (any resemblance to a real business is accidental), the coordinates are loose city centres,
 * the inspection scores are arbitrary, and the Google place ids are `fake-*` ids understood only
 * by the deterministic fake provider (packages/api/src/e2e-support.ts). Nothing here is real
 * DPH or Google data.
 */

interface City {
  area: Area;
  county: string;
  lat: number;
  lng: number;
}
const CITY: Record<string, City> = {
  Canton: { area: "cherokee", county: "Cherokee", lat: 34.2368, lng: -84.4908 },
  Woodstock: { area: "cherokee", county: "Cherokee", lat: 34.1015, lng: -84.5194 },
  "Holly Springs": { area: "cherokee", county: "Cherokee", lat: 34.1763, lng: -84.5011 },
  "Ball Ground": { area: "cherokee", county: "Cherokee", lat: 34.3384, lng: -84.3763 },
  Cumming: { area: "forsyth", county: "Forsyth", lat: 34.2073, lng: -84.1402 },
  "Coal Mountain": { area: "forsyth", county: "Forsyth", lat: 34.3126, lng: -84.1597 },
  Marietta: { area: "cobb", county: "Cobb", lat: 33.9526, lng: -84.5499 },
  Smyrna: { area: "cobb", county: "Cobb", lat: 33.8839, lng: -84.5144 },
  Kennesaw: { area: "cobb", county: "Cobb", lat: 34.0234, lng: -84.6155 },
  Acworth: { area: "cobb", county: "Cobb", lat: 34.0659, lng: -84.6769 },
  Austell: { area: "cobb", county: "Cobb", lat: 33.8126, lng: -84.6338 },
  Alpharetta: { area: "north-fulton", county: "Fulton", lat: 34.0754, lng: -84.2941 },
  Roswell: { area: "north-fulton", county: "Fulton", lat: 34.0232, lng: -84.3616 },
  Milton: { area: "north-fulton", county: "Fulton", lat: 34.1329, lng: -84.3008 },
  "Johns Creek": { area: "north-fulton", county: "Fulton", lat: 34.0289, lng: -84.1986 },
  "Sandy Springs": { area: "north-fulton", county: "Fulton", lat: 33.9304, lng: -84.3733 },
  Dunwoody: { area: "dunwoody", county: "DeKalb", lat: 33.9462, lng: -84.3346 },
};

export interface SeedRestaurant {
  dphId: string;
  name: string;
  address: string;
  city: string;
  county: string;
  area: Area;
  lat: number;
  lng: number;
  /** null = unmatched to Google: no place id, no cuisine tags. */
  googlePlaceId: string | null;
  /** Cuisine tag stored in establishment_cuisine (equals the fake provider's reported cuisine). */
  cuisine: string | null;
  /** Inspection scores, newest first; empty = no inspections on record. */
  scores: number[];
}

// name, city, cuisine, price tier the fake provider reports (null = unknown), scores newest first.
// `unmatched` rows have no Google place id.
type Row = [name: string, city: string, cuisine: string, tier: 1 | 2 | 3 | 4 | null, scores: number[], unmatched?: true];
const ROWS: Row[] = [
  ["Canton Hearth Trattoria", "Canton", "italian", 2, [96, 94, 98]],
  ["Etowah Street Pizzeria", "Canton", "pizza", 1, [88, 91]],
  ["Woodstock Station Taqueria", "Woodstock", "mexican", 1, [92, 95, 90, 93]],
  ["Holly Springs Smokehouse", "Holly Springs", "barbecue", 2, [84, 79]],
  ["Ball Ground Biscuit Co.", "Ball Ground", "american", 1, [], true],
  ["Cherokee Noodle House", "Canton", "chinese", 2, [97]],
  ["Reinhardt Road Sushi", "Woodstock", "japanese", 3, [91, 89, 93]],
  ["Mill Creek Deli", "Woodstock", "american", 1, [72, 75, 68]],
  ["Cumming Square Osteria", "Cumming", "italian", 2, [92, 95, 91, 96, 90]],
  ["Lanier Lakeside Grill", "Cumming", "american", 3, [83, 87]],
  ["Sawnee Taco Bar", "Cumming", "mexican", 1, [90]],
  ["Forsyth Curry Garden", "Cumming", "indian", 2, [94, 92]],
  ["Coal Mountain Wings", "Coal Mountain", "american", 1, [76, 71]],
  ["Vickery Village Bistro", "Cumming", "mediterranean", 3, [98, 96]],
  ["Peachtree Parkway Ramen", "Cumming", "japanese", 2, [85, 88]],
  ["Dawson Forest Steakhouse", "Coal Mountain", "american", 4, [93, 91]],
  ["Marietta Square Pizza Works", "Marietta", "pizza", 2, [95, 97]],
  ["Smyrna Market Trattoria", "Smyrna", "italian", 2, [89, 86]],
  ["Kennesaw Mountain Barbecue", "Kennesaw", "barbecue", 2, [91, 94]],
  ["Acworth Lakeside Seafood", "Acworth", "american", 3, [80, 78]],
  ["Austell Road Tacos", "Austell", "mexican", 1, [66, 70]],
  ["Big Shanty Coffee Counter", "Kennesaw", "american", 1, [], true],
  ["Cobb Parkway Thai", "Marietta", "thai", 2, [96, 93, 97]],
  ["Powder Springs Deli", "Austell", "american", 1, [90, 92]],
  ["Alpharetta Greens Trattoria", "Alpharetta", "italian", 2, [95, 92, 97]],
  ["Avalon Road Sushi", "Alpharetta", "japanese", 3, [94]],
  ["Roswell Mill Italian Kitchen", "Roswell", "italian", 3, [97, 96]],
  ["Canton Street Burger", "Roswell", "american", 2, [88, 85]],
  ["Milton Crossroads Steakhouse", "Milton", "american", 4, [99, 95]],
  ["Johns Creek Dumpling House", "Johns Creek", "chinese", 2, [79, 81]],
  ["Sandy Springs Mediterranean Grill", "Sandy Springs", "mediterranean", 2, [93, 90]],
  ["Windward Pizza Company", "Alpharetta", "pizza", 2, []],
  ["Old Alabama Road Thai", "Roswell", "thai", 2, [91, 89]],
  ["Chattahoochee River Cafe", "Sandy Springs", "american", null, [95]],
  ["Dunwoody Village Trattoria", "Dunwoody", "italian", 2, [90, 93, 94]],
  ["Perimeter Ramen Bar", "Dunwoody", "japanese", 2, [87]],
  ["Georgetown Taqueria", "Dunwoody", "mexican", 1, [82, 85]],
  ["Chamblee Dunwoody Indian Kitchen", "Dunwoody", "indian", 2, [96]],
  ["Ashford Dunwoody Burger Stop", "Dunwoody", "american", null, [74]],
  ["Vermack Road BBQ", "Dunwoody", "barbecue", 2, [92, 88]],
];

/**
 * The fake provider derives cuisine and price tier from the place id, so find a `fake-*` id whose
 * derived values are the ones this row is designed to have.
 */
export function placeIdFor(index: number, cuisine: string, tier: 1 | 2 | 3 | 4 | null): string {
  for (let k = 0; k < 20_000; k++) {
    const id = `fake-${index}-${k}`;
    const r = fakeRatingFor(id);
    if (r.cuisines[0] === cuisine && r.priceTier === tier) return id;
  }
  throw new Error(`no fake place id for ${cuisine} / ${tier}`);
}

export const SEED: SeedRestaurant[] = ROWS.map(([name, city, cuisine, tier, scores, unmatched], i) => {
  const c = CITY[city]!;
  // Small deterministic offset so rows in one city do not share a point.
  const dx = ((i * 37) % 11) / 1000;
  const dy = ((i * 53) % 13) / 1000;
  return {
    dphId: `E2E-SYNTH-${String(i + 1).padStart(3, "0")}`,
    name,
    address: `${100 + i * 7} ${["Main St", "Market St", "Peachtree Pkwy", "Old Mill Rd", "Highway 9"][i % 5]}`,
    city,
    county: c.county,
    area: c.area,
    lat: Number((c.lat + dy).toFixed(5)),
    lng: Number((c.lng + dx).toFixed(5)),
    googlePlaceId: unmatched ? null : placeIdFor(i, cuisine, tier),
    cuisine: unmatched ? null : cuisine,
    scores,
  };
});

/** Reference expectations the specs compare the UI against, derived from the same data. */
export function averageOf(r: SeedRestaurant): number | null {
  return r.scores.length === 0 ? null : r.scores.reduce((a, b) => a + b, 0) / r.scores.length;
}
export function gradeOf(r: SeedRestaurant): "A" | "B" | "C" | "F" | null {
  const avg = averageOf(r);
  if (avg === null) return null;
  return avg >= 90 ? "A" : avg >= 80 ? "B" : avg >= 70 ? "C" : "F";
}
export function priceOf(r: SeedRestaurant): number | null {
  return r.googlePlaceId ? fakeRatingFor(r.googlePlaceId).priceTier : null;
}
export const namesWhere = (pred: (r: SeedRestaurant) => boolean): string[] => SEED.filter(pred).map((r) => r.name).sort();
