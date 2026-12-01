import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import {
  ProviderQuotaError,
  ProviderRequestError,
  ProviderSchemaError,
  ProviderTimeoutError,
  type MatchCandidate,
  type MatchProvider,
} from "@askkevin/providers";
import { schema, type Db } from "../src/index.ts";
import { listPendingReviews, resolveReview, runMatching } from "../src/matching.ts";
import { createTestDb } from "./harness.ts";

const { establishment, matchReview } = schema;
const DAY = 86_400_000;
const NOW = new Date("2026-10-29T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * DAY);

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => {
  ({ db, close } = await createTestDb());
});
afterAll(async () => {
  await close?.();
});
beforeEach(async () => {
  await db.delete(establishment); // cascades match_review
});

let n = 0;
async function seed(over: Partial<typeof establishment.$inferInsert> = {}) {
  n += 1;
  const [row] = await db
    .insert(establishment)
    .values({
      dphId: `dph-${n}`,
      name: "LUIGIS TRATTORIA",
      address: "123 CANTON ST",
      city: "ROSWELL",
      county: "Fulton",
      lat: null,
      lng: null,
      ...over,
    })
    .returning();
  return row!;
}
const load = async (id: string) => (await db.select().from(establishment).where(eq(establishment.id, id)))[0]!;

function cand(over: Partial<MatchCandidate> = {}): MatchCandidate {
  return {
    id: "g-luigis",
    name: "Luigi's Trattoria",
    address: "123 Canton St, Roswell, GA 30075, USA",
    lat: 34.0232,
    lng: -84.3616,
    types: ["italian_restaurant", "restaurant", "food", "establishment"],
    primaryType: "italian_restaurant",
    businessStatus: "OPERATIONAL",
    ...over,
  };
}

interface Fake extends MatchProvider {
  searches: { name: string; address: string }[];
  lookups: string[];
}
type SearchFn = (q: { name: string; address: string }) => MatchCandidate[] | Promise<MatchCandidate[]>;
type LookupFn = (id: string) => MatchCandidate | null | Promise<MatchCandidate | null>;
function fake(search: SearchFn = () => [cand()], lookup: LookupFn = () => null): Fake {
  const f: Fake = {
    searches: [],
    lookups: [],
    async search(q) {
      f.searches.push({ name: q.name, address: q.address });
      return search(q);
    },
    async lookup(id) {
      f.lookups.push(id);
      return lookup(id);
    },
  };
  return f;
}
const run = (google: MatchProvider, extra: Partial<Parameters<typeof runMatching>[0]> = {}) =>
  runMatching({ db, google, now: NOW, ...extra });
const zero = { matched: 0, queued: 0, rejected: 0, refreshed: 0, cleared: 0, errors: 0 };

describe("matching", () => {
  it("stores a confident match with id, confidence, coordinates and timestamps", async () => {
    const e = await seed();
    const g = fake();
    const r = await run(g);
    expect(r).toEqual({ ...zero, matched: 1 });
    const row = await load(e.id);
    expect(row.googlePlaceId).toBe("g-luigis");
    expect(row.matchConfidence).toBeGreaterThanOrEqual(0.85);
    expect(row.lat).toBeCloseTo(34.0232, 6);
    expect(row.lng).toBeCloseTo(-84.3616, 6);
    expect(row.coordsRefreshedAt).toEqual(NOW);
    expect(row.matchAttemptedAt).toEqual(NOW);
    // DPH rows have no coordinates, so the query is name + "street, city, GA"
    expect(g.searches).toEqual([{ name: "LUIGIS TRATTORIA", address: "123 CANTON ST, ROSWELL, GA" }]);
    expect(await db.select().from(matchReview)).toHaveLength(0);
  });

  it("queues a below-threshold match: review rows, no id, coordinates stay NULL", async () => {
    const e = await seed();
    const near = cand({ id: "g-near", name: "Luigi's Pizza & Pasta Bar", address: "123 Canton St, Roswell, GA" });
    const other = cand({ id: "g-other", name: "Midnight Taqueria", address: "123 Canton St, Roswell, GA" });
    const farAway = cand({ id: "g-far", name: "Luigi's Trattoria", address: "900 Alpharetta Hwy, Roswell, GA" });
    const r = await run(fake(() => [near, other, farAway]));
    expect(r).toEqual({ ...zero, queued: 1 });
    const row = await load(e.id);
    expect(row.googlePlaceId).toBeNull();
    expect(row.matchConfidence).toBeNull();
    expect(row.lat).toBeNull();
    expect(row.lng).toBeNull();
    expect(row.coordsRefreshedAt).toBeNull();
    expect(row.matchAttemptedAt).toEqual(NOW);
    const reviews = await db.select().from(matchReview).where(eq(matchReview.establishmentId, e.id));
    // g-other (unrelated name) and g-far (other address) score 0.5, under REVIEW_MIN
    expect(reviews.map((x) => x.candidateId)).toEqual(["g-near"]);
    for (const rv of reviews) {
      expect(rv.provider).toBe("google");
      expect(rv.status).toBe("pending");
      expect(rv.score).toBeGreaterThanOrEqual(0.5);
      expect(rv.score).toBeLessThan(0.85);
    }
  });

  it("keeps only the best three review candidates", async () => {
    const e = await seed();
    const cs = ["a", "b", "c", "d", "e"].map((x) =>
      cand({ id: `g-${x}`, name: `Luigi's Pizza ${x}`, address: "123 Canton St, Roswell, GA" }),
    );
    // partial name match at the exact address: about 0.7, between REVIEW_MIN and the threshold
    const r = await run(fake(() => cs));
    expect(r.queued).toBe(1);
    const reviews = await db.select().from(matchReview).where(eq(matchReview.establishmentId, e.id));
    expect(reviews).toHaveLength(3);
  });

  it("does not re-query within retryAfterDays and never duplicates review rows", async () => {
    const e = await seed();
    const mid = cand({ id: "g-mid", name: "Luigi's Pizza & Pasta Bar", address: "123 Canton St, Roswell, GA" });
    const g = fake(() => [mid]);
    await run(g);
    expect(g.searches).toHaveLength(1);
    const again = await run(g, { now: new Date(NOW.getTime() + 5 * DAY) });
    expect(again).toEqual(zero);
    expect(g.searches).toHaveLength(1);
    // after the retry window it is queried again, and ON CONFLICT DO NOTHING keeps one row
    const later = await run(g, { now: new Date(NOW.getTime() + 31 * DAY) });
    expect(later.queued).toBe(1);
    expect(g.searches).toHaveLength(2);
    expect(await db.select().from(matchReview).where(eq(matchReview.establishmentId, e.id))).toHaveLength(1);
    expect((await load(e.id)).matchAttemptedAt).toEqual(new Date(NOW.getTime() + 31 * DAY));
  });

  it("honors a custom retryAfterDays", async () => {
    await seed();
    const g = fake(() => []);
    await run(g);
    await run(g, { now: new Date(NOW.getTime() + 3 * DAY), retryAfterDays: 2 });
    expect(g.searches).toHaveLength(2);
  });

  it("rejects non-food, closed and wrong candidates", async () => {
    const e = await seed();
    const school = cand({ id: "g-school", types: ["school", "establishment"], primaryType: "school" });
    const grocery = cand({ id: "g-grocery", types: ["supermarket", "grocery_store", "food"], primaryType: "supermarket" });
    const closed = cand({ id: "g-closed", businessStatus: "CLOSED_PERMANENTLY" });
    const wrong = cand({ id: "g-wrong", name: "Zebra Hardware", address: "9 Elm St, Roswell, GA" });
    const r = await run(fake(() => [school, grocery, closed, wrong]));
    expect(r).toEqual({ ...zero, rejected: 1 });
    const row = await load(e.id);
    expect(row.googlePlaceId).toBeNull();
    expect(row.matchAttemptedAt).toEqual(NOW);
    expect(await db.select().from(matchReview)).toHaveLength(0);
  });

  it("an empty result is rejected and stamped", async () => {
    const e = await seed();
    expect(await run(fake(() => []))).toEqual({ ...zero, rejected: 1 });
    expect((await load(e.id)).matchAttemptedAt).toEqual(NOW);
  });

  it("a candidate claimed by another establishment goes to review instead", async () => {
    const owner = await seed({ name: "LUIGIS TRATTORIA", dphId: "owner", googlePlaceId: "g-luigis", coordsRefreshedAt: NOW });
    const dup = await seed({ name: "LUIGIS TRATTORIA", dphId: "dup" });
    const r = await run(fake(() => [cand()]));
    expect(r.matched).toBe(0);
    expect(r.queued).toBe(1);
    expect((await load(dup.id)).googlePlaceId).toBeNull();
    expect((await load(owner.id)).googlePlaceId).toBe("g-luigis");
    const reviews = await db.select().from(matchReview).where(eq(matchReview.establishmentId, dup.id));
    expect(reviews.map((x) => x.candidateId)).toEqual(["g-luigis"]);
  });

  it("a score between 0.5 and REVIEW_MIN is rejected, not queued", async () => {
    await seed();
    const g = fake(() => [cand({ name: "Midnight Taqueria" })]);
    expect(await run(g)).toEqual({ ...zero, rejected: 1 });
    expect(await db.select().from(matchReview)).toHaveLength(0);
  });

  it("assigning a match deletes the establishment's pending Google reviews (others stay)", async () => {
    const e = await seed();
    const other = await seed({ dphId: "other" });
    const row = (establishmentId: string, status: string, candidateId: string) => ({
      establishmentId, provider: "google" as const, candidateId, candidateName: "x", candidateAddress: "y", score: 0.7, status,
    });
    await db.insert(matchReview).values([
      row(e.id, "pending", "old-1"),
      row(e.id, "rejected", "old-2"),
      row(other.id, "pending", "old-3"),
    ]);
    await db.update(establishment).set({ matchAttemptedAt: NOW }).where(eq(establishment.id, other.id));
    const r = await run(fake());
    expect(r.matched).toBe(1);
    const left = (await db.select().from(matchReview)).map((x) => x.candidateId).sort();
    expect(left).toEqual(["old-2", "old-3"]);
  });

  it("two unmatched establishments competing for one candidate: the first wins, the second is queued", async () => {
    const a = await seed({ dphId: "a" });
    const b = await seed({ dphId: "b" });
    const r = await run(fake(() => [cand()]));
    expect(r.matched).toBe(1);
    expect(r.queued).toBe(1);
    const rows = [await load(a.id), await load(b.id)];
    expect(rows.filter((x) => x.googlePlaceId === "g-luigis")).toHaveLength(1);
  });

  it("respects limit, ordered by id", async () => {
    const rows = [];
    for (let i = 0; i < 4; i++) rows.push(await seed({ dphId: `l${i}`, name: `PLACE ${i}` }));
    const g = fake(() => []);
    const r = await run(g, { limit: 2 });
    expect(r.rejected).toBe(2);
    const expected = rows.map((x) => x.id).sort().slice(0, 2);
    const attempted = (await db.select().from(establishment)).filter((x) => x.matchAttemptedAt).map((x) => x.id).sort();
    expect(attempted).toEqual(expected);
    // next run picks up the rest
    const r2 = await run(g, { limit: 2 });
    expect(r2.rejected).toBe(2);
    expect(g.searches).toHaveLength(4);
  });

  it("skips establishments that already have a Google id", async () => {
    await seed({ googlePlaceId: "g-has", coordsRefreshedAt: NOW });
    const g = fake();
    expect(await run(g)).toEqual(zero);
    expect(g.searches).toHaveLength(0);
  });
});

describe("coordinate refresh", () => {
  it("updates stale rows and leaves fresh rows alone", async () => {
    const stale = await seed({ dphId: "stale", googlePlaceId: "g-stale", lat: 1, lng: 2, coordsRefreshedAt: daysAgo(29), matchConfidence: 0.9 });
    const fresh = await seed({ dphId: "fresh", googlePlaceId: "g-fresh", lat: 1, lng: 2, coordsRefreshedAt: daysAgo(27), matchConfidence: 0.9 });
    const never = await seed({ dphId: "never", googlePlaceId: "g-never", lat: 1, lng: 2, coordsRefreshedAt: null, matchConfidence: 0.9 });
    const g = fake(
      () => [],
      (id) => cand({ id, lat: 34.5, lng: -84.5 }),
    );
    const r = await run(g);
    expect(r).toEqual({ ...zero, refreshed: 2 });
    expect(g.lookups.sort()).toEqual(["g-never", "g-stale"]);
    for (const e of [stale, never]) {
      const row = await load(e.id);
      expect(row.lat).toBeCloseTo(34.5, 6);
      expect(row.lng).toBeCloseTo(-84.5, 6);
      expect(row.coordsRefreshedAt).toEqual(NOW);
      expect(row.googlePlaceId).toBe(e.googlePlaceId);
      expect(row.matchConfidence).toBeCloseTo(0.9, 5);
    }
    const f = await load(fresh.id);
    expect(f.lat).toBe(1);
    expect(f.coordsRefreshedAt).toEqual(daysAgo(27));
  });

  it("clearing a match deletes its pending Google reviews", async () => {
    const e = await seed({ googlePlaceId: "g-gone", lat: 1, lng: 2, coordsRefreshedAt: daysAgo(40) });
    await db.insert(matchReview).values({
      establishmentId: e.id, provider: "google", candidateId: "old", candidateName: "x", candidateAddress: "y", score: 0.7,
    });
    await run(fake(() => [], () => null));
    expect(await db.select().from(matchReview).where(eq(matchReview.establishmentId, e.id))).toHaveLength(0);
  });

  it("refreshLimit caps refreshes separately from the matching limit", async () => {
    for (let i = 0; i < 3; i++) await seed({ dphId: `rl${i}`, googlePlaceId: `g-rl${i}`, lat: 1, lng: 2, coordsRefreshedAt: daysAgo(60) });
    for (let i = 0; i < 2; i++) await seed({ dphId: `ml${i}`, name: `OTHER ${i}` });
    const g = fake(() => [], (id) => cand({ id }));
    const r = await run(g, { refreshLimit: 2, limit: 1 });
    expect(r.refreshed).toBe(2);
    expect(r.rejected).toBe(1);
    expect(g.lookups).toHaveLength(2);
    // default refreshLimit (500) is not constrained by a small matching limit
    const r2 = await run(g, { limit: 1, now: new Date(NOW.getTime() + 1000) });
    expect(r2.refreshed).toBe(1);
  });

  it("honors a custom refreshAfterDays", async () => {
    await seed({ googlePlaceId: "g-x", lat: 1, lng: 2, coordsRefreshedAt: daysAgo(10) });
    const g = fake(() => [], (id) => cand({ id }));
    expect((await run(g, { refreshAfterDays: 7 })).refreshed).toBe(1);
  });

  it("a null lookup clears the match and re-queues it for matching", async () => {
    const e = await seed({
      googlePlaceId: "g-gone",
      matchConfidence: 0.9,
      lat: 1,
      lng: 2,
      coordsRefreshedAt: daysAgo(40),
      matchAttemptedAt: daysAgo(40),
    });
    const r = await run(fake(() => [cand({ id: "g-other", name: "Zebra Hardware", address: "9 Elm St" })], () => null));
    // cleared rows are not re-matched in the same run
    expect(r).toEqual({ ...zero, cleared: 1 });
    const row = await load(e.id);
    expect(row.googlePlaceId).toBeNull();
    expect(row.matchConfidence).toBeNull();
    expect(row.lat).toBeNull();
    expect(row.lng).toBeNull();
    expect(row.coordsRefreshedAt).toBeNull();
    expect(row.matchAttemptedAt).toBeNull();
    // the next run re-matches it
    const g = fake();
    const r2 = await run(g);
    expect(r2.matched).toBe(1);
    expect((await load(e.id)).googlePlaceId).toBe("g-luigis");
  });

  it("a permanently closed place is cleared too", async () => {
    const e = await seed({ googlePlaceId: "g-closed", lat: 1, lng: 2, coordsRefreshedAt: daysAgo(40) });
    const r = await run(fake(() => [], () => cand({ id: "g-closed", businessStatus: "CLOSED_PERMANENTLY" })));
    expect(r.cleared).toBe(1);
    expect((await load(e.id)).googlePlaceId).toBeNull();
  });
});

describe("errors", () => {
  it("a quota error stops the run gracefully and keeps earlier work", async () => {
    const a = await seed({ dphId: "q1" });
    const b = await seed({ dphId: "q2" });
    const c = await seed({ dphId: "q3" });
    const [first, second, third] = [a, b, c].sort((x, y) => (x.id < y.id ? -1 : 1));
    let calls = 0;
    const g = fake(() => {
      calls++;
      if (calls === 2) throw new ProviderQuotaError("quota", 429);
      return [cand({ id: `g-${calls}` })];
    });
    const r = await run(g);
    expect(r).toEqual({ ...zero, matched: 1 });
    expect(g.searches).toHaveLength(2);
    expect((await load(first!.id)).googlePlaceId).toBe("g-1");
    expect((await load(second!.id)).matchAttemptedAt).toBeNull();
    expect((await load(third!.id)).matchAttemptedAt).toBeNull();
  });

  it("a timeout stops the run gracefully, including during refresh (no matching afterwards)", async () => {
    await seed({ dphId: "t1", googlePlaceId: "g-t", coordsRefreshedAt: daysAgo(60) });
    const unmatched = await seed({ dphId: "t2" });
    const g = fake(
      () => [cand()],
      () => {
        throw new ProviderTimeoutError("timeout");
      },
    );
    const r = await run(g);
    expect(r).toEqual(zero);
    expect(g.searches).toHaveLength(0);
    expect((await load(unmatched.id)).matchAttemptedAt).toBeNull();
  });

  it("a schema error counts as an error, is retried next run, and the run continues", async () => {
    const a = await seed({ dphId: "s1" });
    const b = await seed({ dphId: "s2" });
    const [first, second] = [a, b].sort((x, y) => (x.id < y.id ? -1 : 1));
    let broken = true;
    const g = fake((q) => {
      if (broken && first!.name === q.name && g.searches.length === 1) throw new ProviderSchemaError("shape", "x");
      return [cand({ id: `g-${g.searches.length}` })];
    });
    const r = await run(g);
    expect(r).toEqual({ ...zero, matched: 1, errors: 1 });
    expect((await load(first!.id)).matchAttemptedAt).toBeNull();
    expect((await load(second!.id)).googlePlaceId).not.toBeNull();
    broken = false;
    const r2 = await run(g, { now: new Date(NOW.getTime() + 1000) });
    expect(r2.matched + r2.queued).toBe(1);
    expect((await load(first!.id)).matchAttemptedAt).not.toBeNull();
  });

  it("a request error during refresh counts as an error and leaves the row untouched", async () => {
    const e = await seed({ googlePlaceId: "g-r", lat: 1, lng: 2, coordsRefreshedAt: daysAgo(60) });
    const r = await run(fake(() => [], () => { throw new ProviderRequestError("500", 500); }));
    expect(r).toEqual({ ...zero, errors: 1 });
    const row = await load(e.id);
    expect(row.googlePlaceId).toBe("g-r");
    expect(row.coordsRefreshedAt).toEqual(daysAgo(60));
  });

  it("rethrows unexpected non-provider errors", async () => {
    await seed();
    await expect(run(fake(() => { throw new TypeError("bug"); }))).rejects.toThrow("bug");
    await seed({ googlePlaceId: "g-b", coordsRefreshedAt: daysAgo(60) });
    await expect(run(fake(() => [], () => { throw new RangeError("bug2"); }))).rejects.toThrow("bug2");
  });
});

it("sanity: the unique google_place_id index exists", async () => {
  const res = await db.execute(sql`select indexname from pg_indexes where indexname = 'establishment_google_place_id_uq'`);
  expect(res.rows).toHaveLength(1);
});

describe("cuisine tags", () => {
  const tagsOf = async (id: string) =>
    (await db.select().from(schema.establishmentCuisine).where(eq(schema.establishmentCuisine.establishmentId, id)))
      .map((r) => r.cuisineSlug)
      .sort();

  it("assigning a match writes normalized tags and upserts the vocabulary", async () => {
    const e = await seed();
    await run(fake(() => [cand({ types: ["italian_restaurant", "pizza_restaurant", "food"], primaryType: "italian_restaurant" })]));
    expect(await tagsOf(e.id)).toEqual(["italian", "pizza"]);
    const vocab = (await db.select().from(schema.cuisineTag)).map((r) => r.slug);
    expect(vocab).toEqual(expect.arrayContaining(["italian", "pizza"]));
  });

  it("unrecognised types yield the in-vocabulary tag 'other'", async () => {
    const e = await seed();
    await run(fake(() => [cand({ types: ["restaurant", "food"], primaryType: "restaurant" })]));
    expect(await tagsOf(e.id)).toEqual(["other"]);
  });

  it("a refresh replaces stale tags, and writes tags for an already-matched untagged row", async () => {
    await db.insert(schema.cuisineTag).values({ slug: "thai" }).onConflictDoNothing();
    const stale = await seed({ dphId: "s", googlePlaceId: "g-s", lat: 1, lng: 2, coordsRefreshedAt: daysAgo(40) });
    const untagged = await seed({ dphId: "u", googlePlaceId: "g-u", lat: 1, lng: 2, coordsRefreshedAt: daysAgo(40) });
    await db.insert(schema.establishmentCuisine).values({ establishmentId: stale.id, cuisineSlug: "thai" });
    const g = fake(() => [], (id) => cand({ id, types: ["mexican_restaurant"], primaryType: "mexican_restaurant" }));
    await run(g);
    expect(await tagsOf(stale.id)).toEqual(["mexican"]);
    expect(await tagsOf(untagged.id)).toEqual(["mexican"]);
    await db.update(establishment).set({ coordsRefreshedAt: daysAgo(40) });
    await run(g); // idempotent rerun
    expect(await tagsOf(stale.id)).toEqual(["mexican"]);
  });

  it("clearing a match removes its tags", async () => {
    await db.insert(schema.cuisineTag).values({ slug: "thai" }).onConflictDoNothing();
    const e = await seed({ googlePlaceId: "g-gone", lat: 1, lng: 2, coordsRefreshedAt: daysAgo(40) });
    await db.insert(schema.establishmentCuisine).values({ establishmentId: e.id, cuisineSlug: "thai" });
    await run(fake(() => [], () => null));
    expect(await tagsOf(e.id)).toEqual([]);
  });
});

describe("match review", () => {
  async function queue(estId: string, candidateId = "g-luigis", score = 0.7) {
    const [rv] = await db
      .insert(matchReview)
      .values({
        establishmentId: estId,
        provider: "google",
        candidateId,
        candidateName: "Luigi's Trattoria",
        candidateAddress: "123 Canton St, Roswell, GA 30075, USA",
        score,
      })
      .returning();
    return rv!;
  }
  const resolve = (google: MatchProvider, reviewId: string, decision: "accept" | "reject") =>
    resolveReview({ db, google, now: NOW, reviewId, decision });

  it("lists pending reviews with the establishment, best score first", async () => {
    const e = await seed();
    await queue(e.id, "g-low", 0.62);
    await queue(e.id, "g-high", 0.71);
    const decided = await queue((await seed({ name: "OTHER" })).id, "g-x");
    await db.update(matchReview).set({ status: "rejected" }).where(eq(matchReview.id, decided.id));
    const rows = await listPendingReviews(db);
    expect(rows.map((r) => r.candidateId)).toEqual(["g-high", "g-low"]);
    expect(rows[0]).toMatchObject({ establishmentName: "LUIGIS TRATTORIA", establishmentAddress: "123 CANTON ST" });
  });

  it("accept looks up the place, stores it with the review score, and drops sibling reviews", async () => {
    const e = await seed();
    const rv = await queue(e.id, "g-luigis", 0.7);
    await queue(e.id, "g-other", 0.65);
    const g = fake(undefined, () => cand());
    expect(await resolve(g, rv.id, "accept")).toBe("accepted");
    expect(g.lookups).toEqual(["g-luigis"]);
    const row = await load(e.id);
    expect(row.googlePlaceId).toBe("g-luigis");
    expect(row.matchConfidence).toBeCloseTo(0.7, 5);
    expect(row.lat).toBeCloseTo(34.0232, 6);
    expect(row.coordsRefreshedAt).toEqual(NOW);
    const reviews = await db.select().from(matchReview);
    expect(reviews.map((r) => [r.candidateId, r.status])).toEqual([["g-luigis", "accepted"]]);
  });

  it("accept refuses a place another establishment already owns, and rejects the review", async () => {
    await seed({ googlePlaceId: "g-luigis", lat: 1, lng: 1 });
    const e = await seed();
    const rv = await queue(e.id);
    expect(await resolve(fake(undefined, () => cand()), rv.id, "accept")).toBe("conflict");
    expect((await load(e.id)).googlePlaceId).toBeNull();
    expect((await db.select().from(matchReview))[0]!.status).toBe("rejected");
  });

  it("accept of a place that is gone or closed changes nothing but the review", async () => {
    const e = await seed();
    const rv = await queue(e.id);
    expect(await resolve(fake(undefined, () => null), rv.id, "accept")).toBe("gone");
    const rv2 = await queue(e.id, "g-closed");
    expect(await resolve(fake(undefined, () => cand({ businessStatus: "CLOSED_PERMANENTLY" })), rv2.id, "accept")).toBe(
      "gone",
    );
    expect((await load(e.id)).googlePlaceId).toBeNull();
    expect((await db.select().from(matchReview)).map((r) => r.status)).toEqual(["rejected", "rejected"]);
  });

  it("reject marks the review without calling Google; unknown or decided ids are not_found", async () => {
    const e = await seed();
    const rv = await queue(e.id);
    const g = fake();
    expect(await resolve(g, rv.id, "reject")).toBe("rejected");
    expect(g.lookups).toEqual([]);
    expect((await db.select().from(matchReview))[0]!.status).toBe("rejected");
    expect(await resolve(g, rv.id, "accept")).toBe("not_found");
    expect(await resolve(g, "00000000-0000-0000-0000-000000000000", "reject")).toBe("not_found");
  });
});
