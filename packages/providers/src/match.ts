/**
 * Pure scoring of "are these two records the same place?" for DPH-vs-Google matching.
 *
 * Formula (all components in [0,1]):
 *
 *   score = (0.5 * nameSim + 0.5 * addrSim) * locFactor * distFactor
 *
 *  - nameSim: weighted Dice coefficient over normalized name tokens (lowercased, accents and
 *    punctuation stripped, "&"/"n" -> and, and/the/of/at/store numbers/corporate noise such as
 *    LLC or INC dropped, generic words such as restaurant/grill/cafe weighted 0.3 instead of
 *    1). Token pairs match exactly or fuzzily (edit-distance ratio >= 0.8, partial credit).
 *    A whitespace-insensitive comparison (ratio >= 0.85) rescues "Mc Donalds"/"McDonalds".
 *    A name containing DBA is also tried as the text after DBA (best variant wins). A lone
 *    chain abbreviation (KFC, MCD, BK, DQ, CFA) expands to the full name.
 *    Containment: if every token of one name is paired in the other AND (that name has >= 2
 *    full-weight tokens carrying >= 60% of the other name's weight, or it is a single known
 *    chain brand word) AND the street address matches exactly (number + street name, no
 *    city/state/ZIP/directional conflict), nameSim is raised to at least 0.88 ("Five Guys" vs
 *    "Five Guys Burgers & Fries"). One generic word (THAI, TACO, PIZZA) never qualifies, so
 *    "Thai" does not match "Thai Orchid". It never applies without an exact street match.
 *    Number words ("Seven"/"7") and spelled-out street words (Pkwy/Parkway) are normalized.
 *  - addrSim: only the street line (first comma segment starting with a digit) is used.
 *    Units (STE/SUITE/UNIT/APT/#...) are removed; USPS street types, route spellings (GA-92,
 *    State Route 92, Highway 92), SAINT/ST, MOUNT/MT and FORT/FT are canonicalised. The street
 *    NUMBER must match exactly (ranges like 100-102 match any member), otherwise addrSim = 0.
 *    If numbers match, addrSim is the weighted Dice over street tokens (street-type words
 *    weigh 0.5). Directionals (N/S/E/W/NE/...) are compared separately: if both sides have
 *    some and neither set contains the other (500 N Main vs 500 S Main), addrSim is halved;
 *    a directional missing on one side is ignored (Google often drops NE/NW). Missing
 *    address => 0.
 *  - locFactor: see the table above locationFactor (state, ZIP, city).
 *  - distFactor: 1 unless BOTH sides have lat/lng. Up to 300 m apart: 1; then it falls
 *    linearly to 0.3 at 1.5 km and stays there.
 *
 * Consequences (see tests): same name + number + street (+ city) => >= 0.95; same chain name
 * with a different street number or street => 0.5 (< 0.6); a missing or foreign address caps
 * the score at 0.5; same street address in a different city/ZIP <= 0.7; an exact address with
 * an unrelated name scores <= 0.5 + 0.5 * nameSim, i.e. below 0.85 unless nameSim >= 0.7.
 * Auto-accept therefore needs a good name match and an exact street address; the review
 * band (REVIEW_MIN..0.85) is handled by the caller.
 */
export interface MatchInput {
  name: string;
  address: string;
  lat?: number;
  lng?: number;
}

export const MATCH_THRESHOLD = 0.85;

const NAME_WEIGHT = 0.5;
const ADDR_WEIGHT = 0.5;
const FUZZY_MIN = 0.8;
const JOINED_MIN = 0.85;
const NEAR_M = 300;
const FAR_M = 1500;
const FAR_FACTOR = 0.3;
const ZIP_MISMATCH_FACTOR = 0.6;
const ZIP_ONLY_MISMATCH_FACTOR = 0.9;
const STATE_MISMATCH_FACTOR = 0.5;
const CITY_MISMATCH_FACTOR = 0.7;
const CONTAINED_NAME_SIM = 0.88;
const CONTAIN_COVERAGE = 0.6;

const NAME_STOP = new Set(["the", "and", "n", "of", "at", "llc", "inc", "corp", "co", "ltd", "lp", "llp", "dba", "company"]);
const NAME_LOW = new Set([
  "restaurant",
  "restaurants",
  "grill",
  "grille",
  "bar",
  "cafe",
  "kitchen",
  "bistro",
  "eatery",
  "diner",
  "food",
  "foods",
  "tavern",
  "pub",
  "house",
  "coffee",
  "deli",
  "donuts",
  "burgers",
  "fries",
  "wings",
  "chicken",
  "sandwiches",
  "famous",
]);

/**
 * Distinctive single-word chain names. Only for these may a one-token name count as "contained"
 * in a longer one ("Bojangles" in "Bojangles Famous Chicken 'n Biscuits"); generic one-word
 * names (THAI, TACO, PIZZA, CHINA) never do, as they would match any "Thai Orchid" or "Taco
 * Bell" at the same address.
 */
const BRAND_WORDS = new Set([
  "bojangles", "zaxbys", "mcdonalds", "wendys", "starbucks", "chipotle", "subway", "dunkin",
  "popeyes", "arbys", "wingstop", "sonic", "applebees", "dennys", "ihop", "cookout", "kroger", "publix",
]);
/** Number words in business names ("Seven Bridges" == "7 Bridges"). */
const NUMBER_WORDS: Record<string, string> = {
  one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10",
  first: "1st", second: "2nd", third: "3rd", fourth: "4th", fifth: "5th", sixth: "6th", seventh: "7th",
  eighth: "8th", ninth: "9th", tenth: "10th",
};
const ROMAN: Record<string, string> = { i: "1", ii: "2", iii: "3", iv: "4", v: "5", vi: "6", vii: "7", viii: "8", ix: "9", x: "10" };
/**
 * Street words spelled out in names ("PEACHTREE PKWY DELI" == "Peachtree Parkway Deli"). "st" is
 * deliberately absent: in names it usually means Saint.
 * A trailing roman numeral (I..X) on a name of 3+ words becomes a digit so numbered siblings at
 * one address ("ROSA'S PIZZA I" vs "II") stay distinct.
 */
const NAME_STREET_WORDS: Record<string, string> = {
  pkwy: "parkway", hwy: "highway", ave: "avenue", blvd: "boulevard", rd: "road",
};

const STREET_TYPES: Record<string, string> = {
  street: "st", st: "st", str: "st",
  road: "rd", rd: "rd",
  avenue: "ave", ave: "ave", av: "ave",
  boulevard: "blvd", blvd: "blvd",
  drive: "dr", dr: "dr",
  parkway: "pkwy", pkwy: "pkwy", pky: "pkwy",
  highway: "hwy", hwy: "hwy",
  lane: "ln", ln: "ln",
  court: "ct", ct: "ct",
  circle: "cir", cir: "cir",
  place: "pl", pl: "pl",
  trail: "trl", trl: "trl",
  terrace: "ter", ter: "ter",
  way: "way",
  square: "sq", sq: "sq",
  loop: "loop",
  pike: "pike",
};
const DIRECTIONS: Record<string, string> = {
  north: "n", n: "n", south: "s", s: "s", east: "e", e: "e", west: "w", w: "w",
  northeast: "ne", ne: "ne", northwest: "nw", nw: "nw", southeast: "se", se: "se", southwest: "sw", sw: "sw",
};
/** State/county route spellings all collapse to "hwy" ("GA-92", "State Route 92", "Highway 92"). */
const ROUTE_WORDS = new Set(["georgia", "ga", "sr", "rte", "route", "state", "us", "highway", "hwy"]);
const UNIT_WORDS = new Set(["ste", "suite", "unit", "apt", "apartment", "bldg", "building", "fl", "floor", "rm", "room", "space", "spc"]);

/** Whole-name abbreviations of the big national chains. */
const NAME_ALIASES: Record<string, string[]> = {
  kfc: ["kentucky", "fried", "chicken"],
  mcd: ["mcdonalds"],
  mcds: ["mcdonalds"],
  bk: ["burger", "king"],
  dq: ["dairy", "queen"],
  cfa: ["chick", "fil", "a"],
};
/** Name-like words in street names that have a standard short form. */
const STREET_WORDS: Record<string, { text: string; weight: number }> = {
  saint: { text: "st", weight: 0.5 },
  mount: { text: "mt", weight: 1 },
  mt: { text: "mt", weight: 1 },
  fort: { text: "ft", weight: 1 },
  ft: { text: "ft", weight: 1 },
};

type Token = { text: string; weight: number };

function clean(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’`.]/g, "");
}

function tokensOf(raw: string): Token[] {
  const base = clean(raw)
    .replace(/#\s*\d+/g, " ")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const kept = base.filter((t) => !NAME_STOP.has(t));
  let words = kept.length > 0 ? kept : base;
  const alias = words.length === 1 ? NAME_ALIASES[words[0]!] : undefined;
  if (alias) words = alias;
  words = words.map((t) => NUMBER_WORDS[t] ?? NAME_STREET_WORDS[t] ?? t);
  const last = words.length >= 3 ? ROMAN[words[words.length - 1]!] : undefined;
  if (last) words[words.length - 1] = last; // "ROSA'S PIZZA II" is not "ROSA'S PIZZA I"
  return words.map((t) => ({ text: t, weight: NAME_LOW.has(t) ? 0.3 : 1 }));
}

/** The full name, plus the trade name after "DBA" when present. */
function nameVariants(raw: string): Token[][] {
  const parts = raw.split(/\bd\/?b\/?a\b/i);
  const variants = [tokensOf(raw)];
  if (parts.length > 1) variants.push(tokensOf(parts[parts.length - 1]!));
  return variants.filter((v) => v.length > 0);
}

function levRatio(a: string, b: string): number {
  if (a === b) return 1;
  const n = Math.max(a.length, b.length);
  if (n === 0) return 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return 1 - prev[b.length]! / n;
}

interface Pairing {
  dice: number;
  /** One side is wholly contained in the other under the strict containment rule. */
  contained: boolean;
}

/** Weighted Dice over tokens with greedy exact-then-fuzzy pairing. Symmetric in its arguments. */
function pairTokens(a: Token[], b: Token[]): Pairing {
  const sum = (t: Token[]) => t.reduce((s, x) => s + x.weight, 0);
  const total = sum(a) + sum(b);
  if (total === 0) return { dice: 0, contained: false };
  type Pair = { i: number; j: number; sim: number };
  const pairs: Pair[] = [];
  a.forEach((x, i) =>
    b.forEach((y, j) => {
      const sim = x.text === y.text ? 1 : Math.min(x.text.length, y.text.length) >= 4 ? levRatio(x.text, y.text) : 0;
      if (sim >= FUZZY_MIN) pairs.push({ i, j, sim });
    }),
  );
  // Highest similarity first; ties broken by token text so the result does not depend on order.
  pairs.sort((p, q) => q.sim - p.sim || a[p.i]!.text.localeCompare(a[q.i]!.text) || p.i - q.i || p.j - q.j);
  const usedA = new Set<number>();
  const usedB = new Set<number>();
  let credit = 0;
  for (const p of pairs) {
    if (usedA.has(p.i) || usedB.has(p.j)) continue;
    usedA.add(p.i);
    usedB.add(p.j);
    credit += (p.sim * (a[p.i]!.weight + b[p.j]!.weight)) / 2;
  }
  // Containment: every token of one side is paired and (a) it has >= 2 full-weight tokens that
  // carry >= 60% of the other side's total weight, or (b) it is a single known brand word.
  const qualifies = (x: Token[], used: Set<number>, y: Token[]) => {
    if (used.size !== x.length) return false;
    const fullW = x.filter((t) => t.weight === 1).length;
    if (fullW >= 2 && fullW / sum(y) >= CONTAIN_COVERAGE) return true;
    return x.length === 1 && BRAND_WORDS.has(x[0]!.text);
  };
  const contained = qualifies(a, usedA, b) || qualifies(b, usedB, a);
  return { dice: Math.min(1, (2 * credit) / total), contained };
}

function nameSimilarity(a: string, b: string): { sim: number; contained: boolean } {
  let sim = 0;
  let contained = false;
  for (const ta of nameVariants(a)) {
    for (const tb of nameVariants(b)) {
      const p = pairTokens(ta, tb);
      const core = (t: Token[]) => t.filter((x) => x.weight === 1).map((x) => x.text).join("");
      const ja = core(ta) || ta.map((x) => x.text).join("");
      const jb = core(tb) || tb.map((x) => x.text).join("");
      // Digits must agree: "pizza1" vs "pizza2" is two places, not a typo.
      const joined = ja.replace(/\D/g, "") === jb.replace(/\D/g, "") ? levRatio(ja, jb) : 0;
      sim = Math.max(sim, p.dice, joined >= JOINED_MIN ? joined : 0);
      contained ||= p.contained;
    }
  }
  return { sim, contained };
}

interface Street {
  numbers: string[];
  /** Inclusive [lo, hi] when the number is a range such as 1200-1204. */
  range: [number, number] | null;
  tokens: Token[];
  dirs: Set<string>;
  city: string;
  zip: string;
  state: string;
}

const STATE_OR_COUNTRY = /^(?:[a-z]{2}(?:\s+\d{5}(?:-\d{4})?)?|usa|united states(?: of america)?|\d{5}(?:-\d{4})?)$/i;

function canonCity(raw: string): string {
  return clean(raw)
    .replace(/\bsaint\b/g, "st")
    .replace(/\bmount\b/g, "mt")
    .replace(/\bfort\b/g, "ft")
    .replace(/[^a-z0-9]/g, "");
}

function parseStreet(raw: string): Street | null {
  const segments = raw.replace(/[\r\n]+/g, ",").split(",").map((s) => s.trim()).filter(Boolean);
  const at = segments.findIndex((s) => /^\d/.test(s));
  if (at < 0) return null;
  const seg = segments[at]!;
  const rest = segments.slice(at + 1);
  const zip = rest.map((s) => /\b(\d{5})(?:-\d{4})?\b/.exec(s)?.[1]).find(Boolean) ?? "";
  const state =
    rest.map((s) => /^([A-Za-z]{2})(?:\s+\d{5}(?:-\d{4})?)?$/.exec(s)?.[1]).find(Boolean)?.toUpperCase() ?? "";
  const cityRaw =
    rest.find((s) => !STATE_OR_COUNTRY.test(s) && !/^(?:ste|suite|unit|apt|bldg|#)/i.test(s) && !/^\d/.test(s)) ?? "";
  const text = clean(seg)
    .replace(/#\s*\S+/g, " ")
    .replace(/[-/]/g, (m, off: number, str: string) =>
      m === "-" && /\d/.test(str[off - 1] ?? "") && /\d/.test(str[off + 1] ?? "") ? "-" : " ",
    );
  const words = text.split(/\s+/).filter(Boolean);
  const first = words.shift();
  if (!first) return null;
  const numbers = first.split("-").map((n) => n.replace(/[^0-9]/g, "")).filter(Boolean);
  if (numbers.length === 0) return null;
  const tokens: Token[] = [];
  const dirTokens: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    if (UNIT_WORDS.has(w)) {
      i++; // drop the unit designator and its identifier
      continue;
    }
    const w2 = w.replace(/[^a-z0-9]/g, "");
    if (!w2) continue;
    if (ROUTE_WORDS.has(w2)) {
      if (tokens[tokens.length - 1]?.text !== "hwy") tokens.push({ text: "hwy", weight: 0.5 });
    } else if (STREET_WORDS[w2]) tokens.push({ ...STREET_WORDS[w2]! });
    else if (STREET_TYPES[w2]) tokens.push({ text: STREET_TYPES[w2]!, weight: 0.5 });
    else if (DIRECTIONS[w2]) dirTokens.push(DIRECTIONS[w2]!);
    else tokens.push({ text: w2.replace(/^(\d+)(st|nd|rd|th)$/, "$1"), weight: 1 });
  }
  // "61 North Ave": with no full-weight street name left, the direction word IS the name.
  const dirs = new Set<string>();
  if (tokens.some((t) => t.weight === 1)) dirTokens.forEach((d) => dirs.add(d));
  else dirTokens.forEach((d) => tokens.push({ text: d, weight: 1 }));
  const range: [number, number] | null =
    numbers.length === 2 ? [Math.min(Number(numbers[0]), Number(numbers[1])), Math.max(Number(numbers[0]), Number(numbers[1]))] : null;
  return { numbers, range, tokens, dirs, city: canonCity(cityRaw), zip, state };
}

function addressSimilarity(sa: Street | null, sb: Street | null): number {
  if (!sa || !sb) return 0;
  const inRange = (r: Street, other: Street) => r.range !== null && other.numbers.some((n) => Number(n) >= r.range![0] && Number(n) <= r.range![1]);
  if (!sa.numbers.some((n) => sb.numbers.includes(n)) && !inRange(sa, sb) && !inRange(sb, sa)) return 0;
  if (sa.tokens.length === 0 || sb.tokens.length === 0) return 0;
  let sim = pairTokens(sa.tokens, sb.tokens).dice;
  const subset = (x: Set<string>, y: Set<string>) => [...x].every((d) => y.has(d));
  if (sa.dirs.size > 0 && sb.dirs.size > 0 && !subset(sa.dirs, sb.dirs) && !subset(sb.dirs, sa.dirs)) sim *= 0.5;
  return sim;
}

/**
 * Location table (each side's state/ZIP/city come from the segments after the street; anything
 * missing on either side means "no information" and stays lenient):
 *
 *   both states present and different                         x0.5  (Rome GA vs Rome NY)
 *   both ZIPs present, same first 5 digits                    x1    (city difference ignored)
 *   both ZIPs present and different, same city or city missing x0.9  (Smyrna 30080 vs 30082)
 *   both ZIPs present and different, cities differ            x0.6
 *   no ZIP comparison, both cities present and different      x0.7
 *   otherwise                                                 x1
 */
function locationFactor(sa: Street | null, sb: Street | null): number {
  if (!sa || !sb) return 1;
  if (sa.state && sb.state && sa.state !== sb.state) return STATE_MISMATCH_FACTOR;
  const citiesDiffer = sa.city !== "" && sb.city !== "" && sa.city !== sb.city;
  if (sa.zip && sb.zip) {
    if (sa.zip === sb.zip) return 1;
    return citiesDiffer ? ZIP_MISMATCH_FACTOR : ZIP_ONLY_MISMATCH_FACTOR;
  }
  return citiesDiffer ? CITY_MISMATCH_FACTOR : 1;
}

function haversineM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function distanceFactor(a: MatchInput, b: MatchInput): number {
  if (a.lat === undefined || a.lng === undefined || b.lat === undefined || b.lng === undefined) return 1;
  if (![a.lat, a.lng, b.lat, b.lng].every(Number.isFinite)) return 1;
  const d = haversineM({ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng });
  if (d <= NEAR_M) return 1;
  if (d >= FAR_M) return FAR_FACTOR;
  return 1 - ((1 - FAR_FACTOR) * (d - NEAR_M)) / (FAR_M - NEAR_M);
}

/** Similarity in [0,1] that two records describe the same place; symmetric. */
export function matchScore(a: MatchInput, b: MatchInput): number {
  const sa = parseStreet(a.address);
  const sb = parseStreet(b.address);
  const addr = addressSimilarity(sa, sb);
  const loc = locationFactor(sa, sb);
  const n = nameSimilarity(a.name, b.name);
  const name = n.contained && addr >= 0.99 && loc === 1 ? Math.max(n.sim, CONTAINED_NAME_SIM) : n.sim;
  const score = (NAME_WEIGHT * name + ADDR_WEIGHT * addr) * loc * distanceFactor(a, b);
  return Math.min(1, Math.max(0, score));
}
