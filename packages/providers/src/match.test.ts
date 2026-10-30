import { describe, expect, it } from "vitest";
import { MATCH_THRESHOLD, matchScore, type MatchInput } from "./match";
import labeled from "../test/fixtures/match-labeled.json";

interface Pair {
  section?: string;
  ambiguous?: boolean;
  category: string;
  match: boolean;
  a: MatchInput;
  b: MatchInput;
}
const pairs = labeled as Pair[];

/** Precision/recall at MATCH_THRESHOLD; ambiguous pairs are excluded from the gates. */
function evaluate(set: Pair[]) {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  const misses: string[] = [];
  for (const p of set.filter((x) => !x.ambiguous)) {
    const s = matchScore(p.a, p.b);
    const predicted = s >= MATCH_THRESHOLD;
    if (predicted && p.match) tp++;
    else if (predicted) {
      fp++;
      misses.push(`FP ${p.category}: ${p.a.name} | ${p.a.address} | ${p.b.name} | ${p.b.address} = ${s}`);
    } else if (p.match) {
      fn++;
      misses.push(`FN ${p.category}: ${p.a.name} | ${p.a.address} | ${p.b.name} | ${p.b.address} = ${s}`);
    }
  }
  return { precision: tp / (tp + fp), recall: tp / (tp + fn), misses: misses.join("\n") };
}
const original = pairs.filter((p) => !p.section);
const heldOut = pairs.filter((p) => p.section === "held-out, added after review");
const heldOut2 = pairs.filter((p) => p.section === "held-out 2, added after second review");

describe("labeled set", () => {
  it("has at least 40 original pairs of both labels, plus the held-out section", () => {
    expect(original.length).toBeGreaterThanOrEqual(40);
    expect(original.filter((p) => p.match).length).toBeGreaterThanOrEqual(15);
    expect(original.filter((p) => !p.match).length).toBeGreaterThanOrEqual(15);
    expect(heldOut.length).toBeGreaterThanOrEqual(45);
  });

  it("original pairs: precision >= 0.98 and recall >= 0.80", () => {
    const r = evaluate(original);
    expect(r.precision, r.misses).toBeGreaterThanOrEqual(0.98);
    expect(r.recall, r.misses).toBeGreaterThanOrEqual(0.8);
  });

  it("held-out pairs (independent reviewer): precision >= 0.98 and recall >= 0.85", () => {
    const r = evaluate(heldOut);
    expect(r.precision, r.misses).toBeGreaterThanOrEqual(0.98);
    expect(r.recall, r.misses).toBeGreaterThanOrEqual(0.85);
  });

  it("second held-out set: precision >= 0.98 and recall >= 0.85", () => {
    expect(heldOut2.length).toBeGreaterThanOrEqual(60);
    const r = evaluate(heldOut2);
    expect(r.precision, r.misses).toBeGreaterThanOrEqual(0.98);
    expect(r.recall, r.misses).toBeGreaterThanOrEqual(0.85);
  });

  it("union: precision >= 0.98 and recall >= 0.85", () => {
    const r = evaluate(pairs);
    expect(r.precision, r.misses).toBeGreaterThanOrEqual(0.98);
    expect(r.recall, r.misses).toBeGreaterThanOrEqual(0.85);
  });

  it("ambiguous non-matches never score as a confident match (>= 0.95)", () => {
    const amb = pairs.filter((p) => p.ambiguous && !p.match);
    expect(amb.length).toBeGreaterThan(0);
    for (const p of amb) expect(matchScore(p.a, p.b)).toBeLessThan(0.95);
  });

  it("is symmetric on every labeled pair", () => {
    for (const p of pairs) expect(matchScore(p.a, p.b)).toBeCloseTo(matchScore(p.b, p.a), 12);
  });

  it("never matches a chain pair 5 miles apart", () => {
    const far = pairs.filter((p) => p.category === "chain-5mi");
    expect(far.length).toBeGreaterThan(0);
    for (const p of far) expect(matchScore(p.a, p.b)).toBeLessThan(0.5);
  });
});

describe("structural rules", () => {
  const dph = (name: string, addr: string) => ({ name, address: addr });
  it("same street address in a different city or ZIP does not auto-match", () => {
    const a = dph("SUBWAY", "100 MAIN ST, ATLANTA, GA 30303");
    expect(matchScore(a, dph("Subway", "100 Main St, Marietta, GA 30060, USA"))).toBeLessThan(MATCH_THRESHOLD);
    expect(matchScore(dph("SUBWAY", "100 MAIN ST, ATLANTA, GA"), dph("Subway", "100 Main St, Marietta, GA, USA"))).toBeLessThan(
      MATCH_THRESHOLD,
    );
    // equal ZIP wins over a mailing-city difference; a missing city/ZIP stays lenient
    expect(matchScore(dph("SUBWAY", "100 MAIN ST, MABLETON, GA 30126"), dph("Subway", "100 Main St, Smyrna, GA 30126, USA"))).toBeGreaterThanOrEqual(0.95);
    expect(matchScore(dph("SUBWAY", "100 MAIN ST"), dph("Subway", "100 Main St, Marietta, GA 30060, USA"))).toBeGreaterThanOrEqual(0.95);
  });

  it("conflicting directionals do not auto-match; a missing one is ignored", () => {
    expect(matchScore(dph("MCDONALDS", "500 N MAIN ST"), dph("McDonald's", "500 S Main St"))).toBeLessThan(MATCH_THRESHOLD);
    expect(matchScore(dph("MCDONALDS", "500 N MAIN ST"), dph("McDonald's", "500 Main St"))).toBeGreaterThanOrEqual(0.95);
    expect(matchScore(dph("MCDONALDS", "1 E PACES FERRY RD"), dph("McDonald's", "1 E Paces Ferry Rd NE"))).toBeGreaterThanOrEqual(0.95);
  });

  it("containment needs an exact street; it cannot rescue same-name different-address pairs", () => {
    const g = dph("Five Guys", "900 Mt Vernon Hwy NE, Atlanta, GA 30328, USA");
    expect(matchScore(dph("FIVE GUYS BURGERS & FRIES", "900 MOUNT VERNON HWY NE, ATLANTA, GA"), g)).toBeGreaterThanOrEqual(0.9);
    expect(matchScore(dph("FIVE GUYS BURGERS & FRIES", "910 MOUNT VERNON HWY NE, ATLANTA, GA"), g)).toBeLessThan(0.6);
    expect(matchScore(dph("FIVE GUYS BURGERS & FRIES", "900 PEACHTREE ST NE, ATLANTA, GA"), g)).toBeLessThan(0.6);
  });

  it("a single generic word is never 'contained' in a longer name at the same address", () => {
    const at = (n: string, g: string) =>
      matchScore({ name: n, address: "210 MAIN ST, WOODSTOCK, GA 30188" }, { name: g, address: "210 Main St, Woodstock, GA 30188, USA" });
    expect(at("THAI", "Thai Orchid")).toBeLessThan(MATCH_THRESHOLD);
    expect(at("TACO", "Taco Bell")).toBeLessThan(MATCH_THRESHOLD);
    expect(at("PIZZA", "Pizza Hut")).toBeLessThan(MATCH_THRESHOLD);
    expect(at("CHINA", "China Garden")).toBeLessThan(MATCH_THRESHOLD);
    expect(at("TACO", "Taco Mac")).toBeLessThan(MATCH_THRESHOLD);
    // but a known chain brand word is, and two-word names with >= 60% coverage are
    expect(at("BOJANGLES FAMOUS CHICKEN N BISCUITS", "Bojangles")).toBeGreaterThanOrEqual(MATCH_THRESHOLD);
    expect(at("ZAXBYS #411", "Zaxby's Chicken Fingers & Buffalo Wings")).toBeGreaterThanOrEqual(MATCH_THRESHOLD);
    expect(at("FIVE GUYS BURGERS & FRIES", "Five Guys")).toBeGreaterThanOrEqual(MATCH_THRESHOLD);
    expect(at("TOKYO SUSHI", "Tokyo Sushi & Grill")).toBeGreaterThanOrEqual(MATCH_THRESHOLD);
  });

  it("state, ZIP and city table", () => {
    const at = (a: string, b: string) => matchScore({ name: "SUBWAY", address: a }, { name: "Subway", address: b });
    expect(at("100 MAIN ST, ROME, GA", "100 Main St, Rome, NY, USA")).toBeLessThan(MATCH_THRESHOLD);
    expect(at("100 MAIN ST, ATLANTA, GA 30303", "100 Main St, Columbus, OH 43004, USA")).toBeLessThan(0.6);
    // same city, different ZIP: still a confident match
    expect(at("100 MAIN ST, ROME, GA 30161", "100 Main St, Rome, GA 30165, USA")).toBeGreaterThanOrEqual(0.9);
    expect(at("1 MAIN ST, SMYRNA, GA 30080", "1 Main St, Smyrna, GA 30082, USA")).toBeGreaterThanOrEqual(0.9);
    // different ZIP and city: review band at best
    expect(at("100 MAIN ST, ATLANTA, GA 30303", "100 Main St, Marietta, GA 30060, USA")).toBeCloseTo(0.6, 5);
    // missing information stays lenient
    expect(at("100 MAIN ST, ATLANTA, GA", "100 Main St, Atlanta, GA 30303, USA")).toBeGreaterThanOrEqual(0.95);
    expect(at("100 MAIN ST", "100 Main St, Atlanta, GA 30303, USA")).toBeGreaterThanOrEqual(0.95);
  });

  it("normalizes number words, spelled-out street words, ranges and trailing numerals", () => {
    const at = "200 BRIDGE ST, CANTON, GA 30114";
    const g = "200 Bridge St, Canton, GA 30114, USA";
    expect(matchScore({ name: "7 BRIDGES GRILL", address: at }, { name: "Seven Bridges Grill", address: g })).toBeGreaterThanOrEqual(0.95);
    expect(matchScore({ name: "PEACHTREE PKWY DELI", address: at }, { name: "Peachtree Parkway Deli", address: g })).toBeGreaterThanOrEqual(0.95);
    expect(matchScore({ name: "ROSA'S PIZZA I", address: at }, { name: "Rosa's Pizza II", address: g })).toBeLessThan(MATCH_THRESHOLD);
    expect(matchScore({ name: "X", address: "1200-1204 HWY 92, A, GA" }, { name: "X", address: "1202 Highway 92, A, GA" })).toBeGreaterThanOrEqual(0.95);
  });

  it("a generic-only name is not 'contained'", () => {
    expect(matchScore(dph("BIG DOG GRILL", "5 MAIN ST"), dph("Grill", "5 Main St"))).toBeLessThan(MATCH_THRESHOLD);
  });

  it("expands chain abbreviations, SAINT/ST, DBA and a bare 'N'", () => {
    const addr = "1 MAIN ST, ATLANTA, GA";
    expect(matchScore(dph("KFC", addr), dph("Kentucky Fried Chicken", "1 Main St, Atlanta, GA"))).toBeGreaterThanOrEqual(0.95);
    expect(matchScore(dph("BK #12", addr), dph("Burger King", "1 Main St, Atlanta, GA"))).toBeGreaterThanOrEqual(0.95);
    expect(matchScore(dph("X", "5 SAINT JOHNS CT"), dph("X", "5 St Johns Ct"))).toBeGreaterThanOrEqual(0.95);
    expect(matchScore(dph("ACME LLC DBA SUSHI HOUSE", addr), dph("Sushi House", "1 Main St, Atlanta, GA"))).toBeGreaterThanOrEqual(0.95);
    expect(matchScore(dph("D/B/A SUSHI HOUSE", addr), dph("Sushi House", "1 Main St, Atlanta, GA"))).toBeGreaterThanOrEqual(0.95);
    expect(matchScore(dph("BOJANGLES CHICKEN N BISCUITS", addr), dph("Bojangles Chicken & Biscuits", "1 Main St, Atlanta, GA"))).toBeGreaterThanOrEqual(0.95);
  });
});

describe("named inequalities", () => {
  const dph = { name: "TACO MAC LLC", address: "1006 N HIGHLAND AVE NE, ATLANTA, GA" };

  it("same name + same street number + same street >= 0.95", () => {
    const g = { name: "Taco Mac", address: "1006 N Highland Ave NE, Atlanta, GA 30306, USA" };
    expect(matchScore(dph, g)).toBeGreaterThanOrEqual(0.95);
  });

  it("same chain name, different street number < 0.6", () => {
    const g = { name: "Taco Mac", address: "1008 N Highland Ave NE, Atlanta, GA 30306, USA" };
    expect(matchScore(dph, g)).toBeLessThan(0.6);
  });

  it("same chain name, different street < 0.6", () => {
    const g = { name: "Taco Mac", address: "1006 Piedmont Rd NE, Atlanta, GA 30306, USA" };
    expect(matchScore(dph, g)).toBeLessThan(0.6);
  });

  it("high name similarity but missing address < threshold", () => {
    expect(matchScore(dph, { name: "Taco Mac", address: "" })).toBeLessThan(MATCH_THRESHOLD);
    expect(matchScore({ name: "Taco Mac", address: "" }, dph)).toBeLessThan(MATCH_THRESHOLD);
  });

  it("high name similarity but foreign address < threshold", () => {
    expect(matchScore(dph, { name: "Taco Mac", address: "Atlanta, GA 30306, USA" })).toBeLessThan(MATCH_THRESHOLD);
    expect(matchScore(dph, { name: "Taco Mac", address: "55 Park Ave, Dunwoody, GA" })).toBeLessThan(MATCH_THRESHOLD);
  });

  it("same address, unrelated name < threshold (different business in the building)", () => {
    expect(matchScore(dph, { name: "Highland Yoga", address: "1006 N Highland Ave NE" })).toBeLessThan(MATCH_THRESHOLD);
  });

  it("normalizes street types, directionals, units, '&'/'and', 'The'", () => {
    const a = { name: "THE SMITH & SONS GRILL", address: "77 NORTH MAIN STREET SUITE 4, CANTON, GA" };
    const b = { name: "Smith and Sons", address: "77 N Main St #4, Canton, GA 30114, USA" };
    expect(matchScore(a, b)).toBeGreaterThanOrEqual(0.95);
  });

  it("coordinates within ~300 m do not penalize; far apart coordinates do", () => {
    const a = { name: "Taco Mac", address: "1006 N Highland Ave NE", lat: 33.7806, lng: -84.3526 };
    const near = { ...a, lat: 33.7808, lng: -84.3528 };
    const far = { ...a, lat: 33.8506, lng: -84.4526 };
    expect(matchScore(a, near)).toBeGreaterThanOrEqual(0.95);
    expect(matchScore(a, far)).toBeLessThan(0.5);
  });

  it("ignores coordinates unless both sides have them", () => {
    const withCoords = { name: "Taco Mac", address: "1006 N Highland Ave NE", lat: 33.78, lng: -84.35 };
    const without = { name: "Taco Mac", address: "1006 N Highland Ave NE" };
    expect(matchScore(withCoords, without)).toBe(matchScore(without, without));
  });

  it("identical inputs score 1; empty inputs score 0", () => {
    expect(matchScore(dph, dph)).toBe(1);
    expect(matchScore({ name: "", address: "" }, { name: "", address: "" })).toBe(0);
  });
});

describe("property", () => {
  // Small seeded PRNG so failures reproduce.
  function rng(seed: number) {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 2 ** 32;
    };
  }
  const words = ["the", "&", "and", "grill", "LLC", "Taco", "Mac", "st.", "#4", "N", "Main", "STE", "12", "é", "'", "-", "", "Cafe", "123", "Hwy"];
  function text(r: () => number): string {
    return Array.from({ length: Math.floor(r() * 7) }, () => words[Math.floor(r() * words.length)]).join(" ");
  }
  function input(r: () => number): MatchInput {
    const base = { name: text(r), address: text(r) };
    return r() < 0.5 ? base : { ...base, lat: 33 + r(), lng: -85 + r() };
  }

  it("is symmetric and within [0,1] for arbitrary inputs", () => {
    const r = rng(42);
    for (let i = 0; i < 2000; i++) {
      const a = input(r);
      const b = input(r);
      const s = matchScore(a, b);
      expect(Number.isFinite(s)).toBe(true);
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThanOrEqual(1);
      expect(s).toBeCloseTo(matchScore(b, a), 12);
    }
  });
});
