/**
 * Pure scoring of "are these two records the same place?" for DPH-vs-Google matching.
 *
 * Formula (all components in [0,1]):
 *
 *   score = (0.5 * nameSim + 0.5 * addrSim) * distFactor
 *
 *  - nameSim: weighted Dice coefficient over normalized name tokens (lowercased, accents and
 *    punctuation stripped, "&"->"and", "and"/"the"/store numbers/corporate noise such as
 *    LLC or INC dropped, generic words such as restaurant/grill/cafe weighted 0.3 instead of
 *    1). Token pairs match exactly or fuzzily (edit-distance ratio >= 0.8, partial credit).
 *    A whitespace-insensitive comparison (ratio >= 0.85) rescues "Mc Donalds"/"McDonalds".
 *  - addrSim: only the street line (the first comma segment starting with a digit) is used.
 *    Units (STE/SUITE/UNIT/APT/#...) are removed, USPS abbreviations and directionals are
 *    canonicalised. The street NUMBER must match exactly (ranges like 100-102 match any
 *    member), otherwise addrSim = 0. If numbers match, addrSim is the weighted Dice over
 *    street tokens (street-type words weigh 0.5, directionals 0.2). Missing address => 0.
 *  - distFactor: 1 unless BOTH sides have lat/lng. Up to 300 m apart: 1; then it falls
 *    linearly to 0.3 at 1.5 km and stays there.
 *
 * Consequences (see tests): same name + number + street => >= 0.95; same chain name with a
 * different street number or street => 0.5 (< 0.6); a missing or foreign address caps the
 * score at 0.5; an exact address with an unrelated name also scores <= 0.5 + 0.5 * nameSim,
 * i.e. below the 0.85 threshold unless nameSim >= 0.7. Auto-accept therefore needs both a good
 * name match and an exact street address; the 0.5..0.85 band goes to the review queue.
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

const NAME_STOP = new Set(["the", "and", "of", "at", "llc", "inc", "corp", "co", "ltd", "lp", "llp", "dba", "company"]);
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
]);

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
const ROUTE_WORDS = new Set(["ga", "sr", "rte", "route", "state", "us", "highway", "hwy"]);
const UNIT_WORDS = new Set(["ste", "suite", "unit", "apt", "apartment", "bldg", "building", "fl", "floor", "rm", "room", "space", "spc"]);

type Token = { text: string; weight: number };

function clean(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’`.]/g, "");
}

function nameTokens(raw: string): Token[] {
  const base = clean(raw)
    .replace(/#\s*\d+/g, " ")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const kept = base.filter((t) => !NAME_STOP.has(t));
  const toks = (kept.length > 0 ? kept : base).map((t) => ({ text: t, weight: NAME_LOW.has(t) ? 0.3 : 1 }));
  return toks;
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

/** Weighted Dice over tokens with greedy exact-then-fuzzy pairing. Symmetric in its arguments. */
function diceTokens(a: Token[], b: Token[]): number {
  const sum = (t: Token[]) => t.reduce((s, x) => s + x.weight, 0);
  const total = sum(a) + sum(b);
  if (total === 0) return 0;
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
    credit += p.sim * (a[p.i]!.weight + b[p.j]!.weight) / 2;
  }
  return Math.min(1, (2 * credit) / total);
}

function nameSimilarity(a: string, b: string): number {
  const ta = nameTokens(a);
  const tb = nameTokens(b);
  if (ta.length === 0 || tb.length === 0) return 0;
  const tokenScore = diceTokens(ta, tb);
  const core = (t: Token[]) => t.filter((x) => x.weight === 1).map((x) => x.text).join("");
  const ja = core(ta) || ta.map((x) => x.text).join("");
  const jb = core(tb) || tb.map((x) => x.text).join("");
  const joined = levRatio(ja, jb);
  return Math.max(tokenScore, joined >= JOINED_MIN ? joined : 0);
}

interface Street {
  numbers: string[];
  tokens: Token[];
}

function parseStreet(raw: string): Street | null {
  const segments = raw.replace(/[\r\n]+/g, ",").split(",").map((s) => s.trim()).filter(Boolean);
  const seg = segments.find((s) => /^\d/.test(s));
  if (!seg) return null;
  const text = clean(seg).replace(/#\s*\S+/g, " ").replace(/[-/]/g, (m, off: number, str: string) =>
    /\d/.test(str[off - 1] ?? "") && /\d/.test(str[off + 1] ?? "") && m === "-" ? "-" : " ",
  );
  const words = text.split(/\s+/).filter(Boolean);
  const first = words.shift();
  if (!first) return null;
  const numbers = first.split("-").map((n) => n.replace(/[^0-9]/g, "")).filter(Boolean);
  if (numbers.length === 0) return null;
  const tokens: Token[] = [];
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
    } else if (STREET_TYPES[w2]) tokens.push({ text: STREET_TYPES[w2]!, weight: 0.5 });
    else if (DIRECTIONS[w2]) tokens.push({ text: DIRECTIONS[w2]!, weight: 0.2 });
    else tokens.push({ text: w2.replace(/^(\d+)(st|nd|rd|th)$/, "$1"), weight: 1 });
  }
  return { numbers, tokens };
}

function addressSimilarity(a: string, b: string): number {
  const sa = parseStreet(a);
  const sb = parseStreet(b);
  if (!sa || !sb) return 0;
  if (!sa.numbers.some((n) => sb.numbers.includes(n))) return 0;
  if (sa.tokens.length === 0 || sb.tokens.length === 0) return 0;
  return diceTokens(sa.tokens, sb.tokens);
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
  const score =
    (NAME_WEIGHT * nameSimilarity(a.name, b.name) + ADDR_WEIGHT * addressSimilarity(a.address, b.address)) *
    distanceFactor(a, b);
  return Math.min(1, Math.max(0, score));
}
