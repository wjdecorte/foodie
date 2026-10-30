import { afterAll, beforeAll, describe, expect, expectTypeOf, it, vi } from "vitest";
import { hc } from "hono/client";
import { type Area, type RatingInfo, type RestaurantView } from "@askkevin/core";
import { schema, type Db } from "@askkevin/db";
import { sql } from "drizzle-orm";
import { ProviderRequestError, type RatingProvider } from "@askkevin/providers";
import { createTestDb } from "@askkevin/db/testing";
import { createApp, type AppType } from "../app";
import { createMemoryBudget } from "../budget";
import { createMemoryCache } from "../cache";

const NOW = new Date("2026-10-29T12:00:00Z");
const AREAS: Area[] = ["cherokee", "forsyth", "cobb", "north-fulton", "dunwoody"];
const CITY: Record<Area, [string, string, number, number]> = {
  cherokee: ["Canton", "Cherokee", 34.2368, -84.4908],
  forsyth: ["Cumming", "Forsyth", 34.2073, -84.1402],
  cobb: ["Marietta", "Cobb", 33.9526, -84.5499],
  "north-fulton": ["Alpharetta", "Fulton", 34.0754, -84.2941],
  dunwoody: ["Dunwoody", "DeKalb", 33.9462, -84.3346],
};
const CUISINE = ["thai", "pizza", "bbq"];
const N = 40; // candidate rows r-0 .. r-39; r-36..39 are unmatched (no google id)

interface Model {
  i: number;
  name: string;
  area: Area;
  matched: boolean;
  rating: number | null;
  reviews: number | null;
  tier: 1 | 2 | 3 | 4 | null;
  /** Cuisine reported by the (fake) provider. */
  cuisine: string;
  /** Cuisine stored in the SQL tag table; deliberately different from the provider's. */
  sqlCuisine: string;
  score: number | null;
}
const model: Model[] = Array.from({ length: N }, (_, i) => {
  const matched = i < 36;
  return {
    i,
    name: `r-${i}`,
    area: AREAS[i % 5]!,
    matched,
    rating: matched ? 3 + (i % 5) * 0.5 : null,
    reviews: matched ? 10 + i * 10 : null,
    tier: matched && i % 7 !== 0 ? ((1 + (i % 4)) as 1 | 2 | 3 | 4) : null,
    cuisine: CUISINE[i % 3]!,
    sqlCuisine: CUISINE[(i + 1) % 3]!,
    score: i % 8 === 0 ? null : 75 + (i % 25),
  };
});

function ratingFor(placeId: string): RatingInfo | undefined {
  const m = model[Number(placeId.slice(2))];
  if (!m || !m.matched) return undefined;
  return {
    provider: "google",
    rating: m.rating,
    reviewCount: m.reviews,
    priceTier: m.tier,
    cuisines: [m.cuisine],
    url: `https://maps.example/${placeId}`,
    status: "ok",
  };
}

let db: Db;
let close: () => Promise<void>;
const idOf: Record<string, string> = {};

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  await db.insert(schema.cuisineTag).values(CUISINE.map((slug) => ({ slug })));
  for (const m of model) {
    const [name, county, lat, lng] = CITY[m.area];
    const [row] = await db
      .insert(schema.establishment)
      .values({
        dphId: m.name,
        name: m.name,
        address: `${m.i} Main St`,
        city: name,
        county,
        area: m.area,
        lat: lat + m.i * 0.001,
        lng: lng + m.i * 0.001,
        googlePlaceId: m.matched ? `g-${m.i}` : null,
      })
      .returning({ id: schema.establishment.id });
    idOf[m.name] = row!.id;
    await db.insert(schema.establishmentCuisine).values({ establishmentId: row!.id, cuisineSlug: m.sqlCuisine });
    if (m.score !== null) {
      await db.insert(schema.inspection).values({
        establishmentId: row!.id,
        inspectedOn: "2026-08-01",
        score: m.score,
        grade: m.score >= 90 ? "A" : m.score >= 80 ? "B" : "C",
        sourceUrl: "u",
      });
    }
  }
  // r-1 also has an old (outside 24 months) and a mid inspection
  await db.insert(schema.inspection).values([
    { establishmentId: idOf["r-1"]!, inspectedOn: "2020-01-01", score: 60, grade: "F", sourceUrl: "u" },
    { establishmentId: idOf["r-1"]!, inspectedOn: "2025-12-01", score: 88, grade: "B", sourceUrl: "u" },
  ]);
  // non-candidates: null coordinates, null area
  for (const [dphId, patch] of [
    ["nc-coords", { lat: null, lng: null, area: "cobb" as Area }],
    ["nc-half", { lat: 34, lng: null, area: "cobb" as Area }],
    ["nc-area", { lat: 33.7, lng: -84.4, area: null }],
  ] as const) {
    const [row] = await db
      .insert(schema.establishment)
      .values({ dphId, name: dphId, address: "x", city: "Atlanta", county: "Fulton", googlePlaceId: `g-${dphId}`, ...patch })
      .returning({ id: schema.establishment.id });
    idOf[dphId] = row!.id;
  }
});

afterAll(async () => {
  await close?.();
});

function fakeProvider(mode: "ok" | "down" = "ok") {
  const calls: string[][] = [];
  const provider: RatingProvider = {
    async fetchMany(ids) {
      calls.push([...ids]);
      if (mode === "down") throw new ProviderRequestError("down", 503);
      const out = new Map<string, RatingInfo>();
      for (const id of ids) {
        const r = ratingFor(id);
        if (r) out.set(id, r);
      }
      return out;
    },
  };
  return { provider, calls, fetchedIds: () => calls.flat() };
}

function setup(opts: { mode?: "ok" | "down"; google?: null; rng?: () => number; randomUuid?: () => string; pickScanCap?: number; listMaxLoops?: number } = {}) {
  const fake = fakeProvider(opts.mode);
  const budget = createMemoryBudget({ daily: { google: 100000 } });
  const app = createApp({
    db,
    google: opts.google === null ? null : fake.provider,
    cache: createMemoryCache(),
    budget,
    now: () => NOW,
    ...(opts.rng ? { rng: opts.rng } : {}),
    ...(opts.randomUuid ? { randomUuid: opts.randomUuid } : {}),
    ...(opts.listMaxLoops ? { listMaxLoops: opts.listMaxLoops } : {}),
    ...(opts.pickScanCap ? { pickScanCap: opts.pickScanCap } : {}),
  });
  return { app, fake, budget };
}

interface ListBody {
  items: RestaurantView[];
  nextCursor: string | null;
  ratingFilterSkipped: string[];
  mayHaveMore: boolean;
}
async function list(app: ReturnType<typeof setup>["app"], qs: string) {
  const res = await app.request(`/restaurants?${qs}`);
  const text = await res.text();
  expect(text).not.toContain("stack");
  return { status: res.status, body: JSON.parse(text) as ListBody };
}
const names = (b: ListBody) => b.items.map((i) => i.establishment.name).sort();
const expected = (pred: (m: Model) => boolean) => model.filter(pred).map((m) => m.name).sort();
const ALL = "limit=50";

describe("GET /restaurants filters", () => {
  let app: ReturnType<typeof setup>["app"];
  beforeAll(() => {
    app = setup().app;
  });

  it("returns candidates only (no null-coordinate or null-area rows)", async () => {
    const { status, body } = await list(app, ALL);
    expect(status).toBe(200);
    expect(names(body)).toEqual(expected(() => true));
    expect(body.nextCursor).toBeNull();
    expect(body.mayHaveMore).toBe(false);
    expect(body.items[0]!.google?.status).toBe("ok");
  });

  it("filters by areas", async () => {
    const { body } = await list(app, `${ALL}&areas=cobb,dunwoody`);
    expect(names(body)).toEqual(expected((m) => m.area === "cobb" || m.area === "dunwoody"));
  });

  it("filters by city", async () => {
    const { body } = await list(app, `${ALL}&city=marietta`);
    expect(names(body)).toEqual(expected((m) => m.area === "cobb"));
  });

  it("filters by near and bounds", async () => {
    const near = await list(app, `${ALL}&near=34.0754,-84.2941,1`);
    expect(near.body.items.length).toBeGreaterThan(0);
    expect(near.body.items.every((i) => i.establishment.area === "north-fulton")).toBe(true);
    const bounds = await list(app, `${ALL}&bounds=34.3,34.15,-84.0,-84.6`);
    expect(bounds.body.items.length).toBeGreaterThan(0);
    expect(bounds.body.items.every((i) => ["cherokee", "forsyth"].includes(i.establishment.area!))).toBe(true);
  });

  it("filters cuisines in SQL only (stored tags, not provider cuisines)", async () => {
    const { body } = await list(app, `${ALL}&cuisines=thai,bbq`);
    expect(names(body)).toEqual(expected((m) => m.sqlCuisine !== "pizza"));
    // provider-reported cuisines play no part: this differs from a provider-based filter
    expect(names(body)).not.toEqual(expected((m) => m.matched && m.cuisine !== "pizza"));
  });

  it("near is decided by SQL only (no sphere-vs-spheroid disagreement)", async () => {
    const [lat, lng] = [34.0754, -84.2941];
    const target = idOf["r-3"]!;
    const res = await db.execute(
      sql`SELECT ST_Distance(location, ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography) AS d FROM establishment WHERE id = ${target}`,
    );
    const miles = Number((res.rows[0] as { d: number | string }).d) / 1609.344;
    const inside = await list(app, `${ALL}&near=${lat},${lng},${miles * 1.0000001}`);
    expect(inside.body.items.map((i) => i.establishment.id)).toContain(target);
    const outside = await list(app, `${ALL}&near=${lat},${lng},${miles * 0.9999999}`);
    expect(outside.body.items.map((i) => i.establishment.id)).not.toContain(target);
  });

  it("filters by price, with unknown handling", async () => {
    const strict = await list(app, `${ALL}&priceMin=3`);
    expect(names(strict.body)).toEqual(expected((m) => m.tier !== null && m.tier >= 3));
    const loose = await list(app, `${ALL}&priceMin=3&priceMax=3&includeUnknownPrice=true`);
    expect(names(loose.body)).toEqual(expected((m) => m.tier === null || m.tier === 3));
    const max = await list(app, `${ALL}&priceMax=1`);
    expect(names(max.body)).toEqual(expected((m) => m.tier === 1));
  });

  it("filters by rating and review count", async () => {
    const g = await list(app, `${ALL}&minGoogle=4.5`);
    // unmatched rows cannot be evaluated: kept, and the notice is reported
    expect(names(g.body)).toEqual(expected((m) => !m.matched || m.rating! >= 4.5));
    expect(g.body.ratingFilterSkipped).toEqual(["google"]);
    const r = await list(app, `${ALL}&minReviews=200`);
    expect(names(r.body)).toEqual(expected((m) => !m.matched || m.reviews! >= 200));
  });

  it("filters by health; no-inspection rows excluded unless opted in; never 0/NaN", async () => {
    const strict = await list(app, `${ALL}&minHealth=90`);
    expect(names(strict.body)).toEqual(expected((m) => m.score !== null && m.score >= 90));
    const loose = await list(app, `${ALL}&minHealth=90&includeNoInspection=true`);
    expect(names(loose.body)).toEqual(expected((m) => m.score === null || m.score >= 90));
    const none = loose.body.items.find((i) => i.establishment.name === "r-0")!;
    expect(none.health.average).toBeNull();
    expect(none.health.grade).toBeNull();
    const grade = await list(app, `${ALL}&minGrade=A`);
    expect(names(grade.body)).toEqual(expected((m) => m.score !== null && m.score >= 90));
    const all = await list(app, ALL);
    for (const it of all.body.items) {
      if (it.health.average !== null) expect(Number.isFinite(it.health.average)).toBe(true);
    }
    const raw = JSON.stringify(all.body);
    expect(raw).not.toContain("NaN");
    expect(all.body.items.find((i) => i.establishment.name === "r-0")!.health.average).toBeNull();
  });

  it("combines filters with AND", async () => {
    const { body } = await list(app, `${ALL}&areas=cobb&minHealth=85&cuisines=thai`);
    expect(names(body)).toEqual(
      expected((m) => m.area === "cobb" && m.sqlCuisine === "thai" && m.score !== null && m.score >= 85),
    );
  });

  it("ignores unknown params including minYelp and empty list params", async () => {
    const base = await list(app, ALL);
    const { status, body } = await list(app, `${ALL}&minYelp=5&foo=bar&areas=&cuisines=`);
    expect(status).toBe(200);
    expect(names(body)).toEqual(names(base.body));
  });

  it("returns 400 invalid_query with issues for bad values", async () => {
    for (const qs of ["priceMin=9", "minGoogle=abc", "sort=bogus", "near=1,2", "areas=mars"]) {
      const res = await app.request(`/restaurants?${qs}`);
      expect(res.status).toBe(400);
      const text = await res.text();
      expect(text).not.toContain("stack");
      const body = JSON.parse(text) as { error: string; issues: { path: unknown; message: string }[] };
      expect(body.error).toBe("invalid_query");
      expect(body.issues.length).toBeGreaterThan(0);
    }
  });

  it("clamps limit", async () => {
    const zero = await list(app, "limit=0");
    expect(zero.body.items).toHaveLength(1);
    expect(zero.body.nextCursor).not.toBeNull();
    const big = await list(app, "limit=999");
    expect(big.body.items).toHaveLength(N);
  });

  it("returns 400 invalid_cursor for a bad cursor", async () => {
    const res = await app.request("/restaurants?cursor=garbage");
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_cursor" });
  });
});

describe("GET /restaurants paging and sorting", () => {
  it("pages exactly once through a heavily trimmed result", async () => {
    const { app } = setup();
    const big = await list(app, `${ALL}&minGoogle=4`);
    const bigIds = big.body.items.map((i) => i.establishment.id);
    expect(bigIds.length).toBeGreaterThan(10);

    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const { body }: { body: ListBody } = await list(app, `limit=5&minGoogle=4${cursor ? `&cursor=${cursor}` : ""}`);
      expect(body.items.length).toBeLessThanOrEqual(5);
      if (body.nextCursor !== null) {
        expect(body.mayHaveMore).toBe(true);
        expect(body.items).toHaveLength(5); // dense data: a continued page is always full
      } else {
        expect(body.mayHaveMore).toBe(false);
      }
      seen.push(...body.items.map((i) => i.establishment.id));
      cursor = body.nextCursor;
      pages += 1;
      expect(pages).toBeLessThan(30);
    } while (cursor);
    expect(pages).toBeGreaterThanOrEqual(3);
    expect(new Set(seen).size).toBe(seen.length);
    expect([...seen].sort()).toEqual([...bigIds].sort()); // union of pages equals the big result (sort is page-local)
  });

  it("reports mayHaveMore when the loop budget is exhausted with fewer than limit accepted", async () => {
    const { app } = setup({ listMaxLoops: 2 });
    // no score reaches 100, so nothing passes; with limit=1 a request scans 2 batches of 10 rows = 20 of 40
    const first = await list(app, "limit=1&minHealth=100");
    expect(first.body.items.length).toBe(0);
    expect(first.body.nextCursor).not.toBeNull();
    expect(first.body.mayHaveMore).toBe(true);
    // following the cursors terminates and never repeats
    const seen: string[] = [];
    let cursor: string | null = first.body.nextCursor;
    let hops = 0;
    while (cursor) {
      const { body }: { body: ListBody } = await list(app, `limit=1&minHealth=100&cursor=${cursor}`);
      seen.push(...body.items.map((i) => i.establishment.id));
      cursor = body.nextCursor;
      expect(++hops).toBeLessThan(20);
    }
    expect(seen).toEqual([]);
    expect(hops).toBe(1); // 40 rows at 20 per request
  });

  it("reuses the cache across pages", async () => {
    const { app, fake } = setup();
    const p1 = await list(app, "limit=5");
    const after1 = fake.fetchedIds().length;
    expect(after1).toBeGreaterThan(0);
    await list(app, `limit=5&cursor=${p1.body.nextCursor}`);
    const ids = fake.fetchedIds();
    expect(new Set(ids).size).toBe(ids.length); // no id fetched twice
  });

  it("enriches only what it returns: fetched ids == the page (never 3x)", async () => {
    const { app, fake } = setup();
    const { body } = await list(app, "limit=10");
    const returned = body.items.map((i) => i.establishment.googlePlaceId).filter(Boolean);
    expect(body.items).toHaveLength(10);
    expect([...fake.fetchedIds()].sort()).toEqual([...returned].sort());
  });

  it("does not fetch ratings for health-rejected rows", async () => {
    const { app, fake } = setup();
    const { body } = await list(app, "limit=5&minHealth=95");
    expect(body.items.length).toBeGreaterThan(0);
    for (const id of fake.fetchedIds()) {
      const m = model[Number(id.slice(2))]!;
      expect(m.score).not.toBeNull();
      expect(m.score!).toBeGreaterThanOrEqual(95);
    }
    expect(fake.fetchedIds().length).toBeLessThanOrEqual(5);
  });

  it("parses enums and booleans case-insensitively", async () => {
    const { app } = setup();
    const a = await list(app, `${ALL}&areas=COBB&minGrade=a&sort=RATING&includeUnknownPrice=TRUE&priceMin=3`);
    const b = await list(app, `${ALL}&areas=cobb&minGrade=A&sort=rating&includeUnknownPrice=true&priceMin=3`);
    expect(a.status).toBe(200);
    expect(a.body.items.map((i) => i.establishment.id)).toEqual(b.body.items.map((i) => i.establishment.id));
  });

  it("applies sort page-locally", async () => {
    const { app } = setup();
    const def = await list(app, "limit=8");
    const byRating = await list(app, "limit=8&sort=rating");
    expect(byRating.body.items.map((i) => i.establishment.id).sort()).toEqual(
      def.body.items.map((i) => i.establishment.id).sort(),
    );
    expect(byRating.body.nextCursor).toBe(def.body.nextCursor);
    const ratings = byRating.body.items.map((i) => i.google?.rating ?? -1);
    expect(ratings).toEqual([...ratings].sort((a, b) => b - a));
    const dist = await list(app, `limit=8&sort=distance&near=34.0754,-84.2941,50`);
    expect(dist.status).toBe(200);
    // sort=distance without near falls back to the default (best) order
    const noOrigin = await list(app, "limit=8&sort=distance");
    expect(noOrigin.body.items.map((i) => i.establishment.id)).toEqual(def.body.items.map((i) => i.establishment.id));
  });
});

describe("rating provider failure", () => {
  it("serves health-only items with a notice when the provider is down", async () => {
    const { app, fake } = setup({ mode: "down" });
    const { status, body } = await list(app, `${ALL}&minGoogle=4`);
    expect(status).toBe(200);
    expect(fake.calls.length).toBeGreaterThan(0);
    expect(body.ratingFilterSkipped).toEqual(["google"]);
    expect(body.items.length).toBe(N);
    for (const it of body.items) {
      if (it.establishment.googlePlaceId) expect(it.google?.status).toBe("unavailable");
    }
    const withHealth = body.items.find((i) => i.establishment.name === "r-3")!;
    expect(withHealth.health.average).not.toBeNull();
  });

  it("cuisine filter returns every SQL match when the provider is down or google is null", async () => {
    const want = expected((m) => m.sqlCuisine === "thai");
    for (const o of [{ mode: "down" as const }, { google: null }]) {
      const { app } = setup(o);
      const { status, body } = await list(app, `${ALL}&cuisines=thai`);
      expect(status).toBe(200);
      expect(names(body)).toEqual(want);
    }
  });

  it("with google: null makes no provider calls and consumes no budget", async () => {
    const { app, budget } = setup({ google: null });
    const before = budget.remaining("google");
    const { status, body } = await list(app, `${ALL}&minGoogle=4`);
    expect(status).toBe(200);
    expect(body.ratingFilterSkipped).toEqual(["google"]);
    expect(body.items.length).toBe(N);
    for (const it of body.items) {
      if (it.establishment.googlePlaceId) expect(it.google?.status).toBe("unavailable");
      else expect(it.google).toBeNull();
    }
    expect(budget.remaining("google")).toBe(before);
  });
});

describe("GET /restaurants/pick", () => {
  const sortedIds = () => model.map((m) => idOf[m.name]!).sort();
  const LOW = "00000000-0000-4000-8000-000000000000";
  const HIGH = "ffffffff-ffff-4fff-bfff-ffffffffffff";
  const pick = async (app: ReturnType<typeof setup>["app"], qs = "") => {
    const res = await app.request(`/restaurants/pick?${qs}`);
    expect(res.status).toBe(200);
    return (await res.json()) as { item: RestaurantView | null; searchedAll: boolean };
  };

  it("is not shadowed by /:id and is deterministic with injected randomness", async () => {
    const { app } = setup({ rng: () => 0, randomUuid: () => LOW });
    const a = await pick(app);
    expect(a.item?.establishment.id).toBe(sortedIds()[0]);
    const b = await pick(app);
    expect(b.item?.establishment.id).toBe(a.item?.establishment.id);
    const { app: app2 } = setup({ rng: () => 0.999, randomUuid: () => LOW });
    expect((await pick(app2)).item?.establishment.id).toBe(sortedIds()[N - 1]);
  });

  it("honors exclude", async () => {
    const { app } = setup({ rng: () => 0, randomUuid: () => LOW });
    const ids = sortedIds();
    expect((await pick(app, `exclude=${ids[0]}`)).item?.establishment.id).toBe(ids[1]);
    const all = await pick(app, `exclude=${ids.join(",").toUpperCase()}`); // ids are matched case-insensitively
    expect(all).toEqual({ item: null, searchedAll: true });
  });

  it("reports searchedAll: false when the scan cap stops the search", async () => {
    const { app } = setup({ randomUuid: () => LOW, pickScanCap: 5 });
    const ids = sortedIds();
    const r = await pick(app, `exclude=${ids.slice(0, 5).join(",")}`);
    expect(r).toEqual({ item: null, searchedAll: false });
  });

  it("enriches a single item when no post-enrichment filter is active", async () => {
    const { app, fake } = setup({ rng: () => 0, randomUuid: () => LOW });
    const unmatched = model.filter((m) => !m.matched).map((m) => idOf[m.name]!);
    const r = await pick(app, `exclude=${unmatched.join(",")}`);
    expect(r.item).not.toBeNull();
    expect(fake.fetchedIds()).toHaveLength(1);
    // health-only filters stay local: rejected rows are never fetched
    const h = setup({ rng: () => 0, randomUuid: () => LOW });
    const hr = await pick(h.app, "minHealth=95");
    expect(hr.item?.health.average).toBeGreaterThanOrEqual(95);
    expect(h.fake.fetchedIds().length).toBeLessThanOrEqual(1);
  });

  it("enriches in groups of at most 5 when a rating filter is active", async () => {
    const { app, fake } = setup({ rng: () => 0, randomUuid: () => LOW });
    const unmatched = model.filter((m) => !m.matched).map((m) => idOf[m.name]!);
    const r = await pick(app, `minGoogle=5&exclude=${unmatched.join(",")}`); // unmatched rows are kept by core
    expect(r.item?.google?.rating).toBe(5);
    expect(fake.calls.length).toBeGreaterThan(0);
    for (const c of fake.calls) expect(c.length).toBeLessThanOrEqual(5);
  });

  it("wraps around when the random start is past every id", async () => {
    const { app } = setup({ rng: () => 0, randomUuid: () => HIGH });
    expect((await pick(app)).item?.establishment.id).toBe(sortedIds()[0]);
  });

  it("applies filters and returns null item on an empty set", async () => {
    const { app } = setup({ randomUuid: () => LOW });
    const cobb = await pick(app, "areas=cobb");
    expect(cobb.item?.establishment.area).toBe("cobb");
    expect(await pick(app, "city=Nowhere")).toEqual({ item: null, searchedAll: true });
    const bad = await app.request("/restaurants/pick?priceMin=9");
    expect(bad.status).toBe(400);
  });

  it("works with default randomness", async () => {
    const { app } = setup();
    expect((await pick(app)).item).not.toBeNull();
  });
});

describe("GET /restaurants/:id", () => {
  let app: ReturnType<typeof setup>["app"];
  beforeAll(() => {
    app = setup().app;
  });
  it("returns the view with all inspections newest first and the source url", async () => {
    const res = await app.request(`/restaurants/${idOf["r-1"]}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      item: RestaurantView;
      inspections: { inspectedOn: string }[];
      sourceUrl: string;
    };
    expect(body.item.establishment.name).toBe("r-1");
    expect(body.item.google?.status).toBe("ok");
    expect(body.inspections.map((i) => i.inspectedOn)).toEqual(["2026-08-01", "2025-12-01", "2020-01-01"]);
    // the 2020 inspection is outside the 24-month health window but still listed above
    expect(body.item.health).toMatchObject({ average: 82, count: 2 });
    expect(body.sourceUrl).toBe("https://ga.healthinspections.us/stateofgeorgia/");
  });

  it("returns 404 for unknown, malformed, and non-candidate ids", async () => {
    for (const id of [
      "00000000-0000-4000-8000-000000000000",
      "not-a-uuid",
      "%20",
      idOf["nc-coords"]!,
      idOf["nc-half"]!,
      idOf["nc-area"]!,
    ]) {
      const res = await app.request(`/restaurants/${id}`);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "not_found" });
    }
  });
});

describe("GET /restaurants/by-ids", () => {
  const byIds = async (app: ReturnType<typeof setup>["app"], ids: string) => {
    const res = await app.request(`/restaurants/by-ids?ids=${ids}`);
    return { status: res.status, body: (await res.json()) as { items: RestaurantView[]; error?: string } };
  };
  const nameList = (b: { items: RestaurantView[] }) => b.items.map((i) => i.establishment.name);

  it("returns views in the requested order, enriched like the other routes", async () => {
    const { app } = setup();
    const { status, body } = await byIds(app, [idOf["r-5"], idOf["r-1"], idOf["r-30"]].join(","));
    expect(status).toBe(200);
    expect(nameList(body)).toEqual(["r-5", "r-1", "r-30"]);
    expect(body.items[1]!.google?.status).toBe("ok");
    expect(body.items[1]!.health).toMatchObject({ average: 82, count: 2 });
  });

  it("silently skips unknown and non-candidate ids and dedupes repeats", async () => {
    const { app } = setup();
    const ids = [idOf["r-2"], "00000000-0000-4000-8000-000000000000", idOf["nc-coords"], idOf["r-2"], idOf["r-0"]!.toUpperCase()].join(",");
    const { status, body } = await byIds(app, ids);
    expect(status).toBe(200);
    expect(nameList(body)).toEqual(["r-2", "r-0"]);
  });

  it("returns an empty list for an empty ids value", async () => {
    const { app } = setup();
    expect(await byIds(app, "")).toEqual({ status: 200, body: { items: [] } });
  });

  it("rejects more than 50 ids and non-uuid ids with 400 invalid_query", async () => {
    const { app } = setup();
    const many = Array.from({ length: 51 }, () => idOf["r-1"]).join(",");
    const fifty = Array.from({ length: 50 }, () => idOf["r-1"]).join(",");
    expect((await byIds(app, fifty)).status).toBe(200);
    for (const ids of [many, "not-a-uuid", `${idOf["r-1"]},nope`]) {
      const r = await byIds(app, ids);
      expect(r.status).toBe(400);
      expect(r.body.error).toBe("invalid_query");
    }
  });

  it("serves health-only items when the provider is down, and unavailable ratings with google null", async () => {
    for (const o of [{ mode: "down" as const }, { google: null }]) {
      const { app } = setup(o);
      const { status, body } = await byIds(app, [idOf["r-3"], idOf["r-4"]].join(","));
      expect(status).toBe(200);
      expect(nameList(body)).toEqual(["r-3", "r-4"]);
      expect(body.items[0]!.google?.status).toBe("unavailable");
      expect(body.items[0]!.health.average).not.toBeNull();
    }
  });

  it("is not shadowed by /restaurants/:id", async () => {
    const { app } = setup();
    const res = await app.request("/restaurants/by-ids");
    expect(res.status).toBe(400); // ids is required here; /:id would have answered 404 not_found
    expect(((await res.json()) as { error: string }).error).toBe("invalid_query");
  });

  it("is typed for the hc client", async () => {
    const { app } = setup();
    const client = hc<AppType>("http://localhost", {
      fetch: (input: string | URL | Request, init?: RequestInit) => app.fetch(new Request(input, init)),
    });
    const res = await client.restaurants["by-ids"].$get({ query: { ids: idOf["r-1"]! } });
    expect(res.status).toBe(200);
    const body = await res.json();
    if ("items" in body) expectTypeOf(body.items[0]!.health.average).toEqualTypeOf<number | null>();
  });
});

describe("errors and typed client", () => {
  it("returns a sanitized 500 and logs only the message without URLs", async () => {
    const broken = {
      select() {
        throw new Error("connect failed postgres://user:secret@host:5432/db now");
      },
    } as unknown as Db;
    const app = createApp({
      db: broken,
      google: null,
      cache: createMemoryCache(),
      budget: createMemoryBudget({ daily: { google: 1 } }),
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await app.request("/restaurants");
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "internal" });
    const logged = spy.mock.calls.flat().join(" ");
    spy.mockRestore();
    expect(logged).toContain("connect failed");
    expect(logged).not.toContain("secret");
    expect(logged).not.toContain("postgres://");
  });

  it("exposes a typed hc client", async () => {
    const { app } = setup();
    const client = hc<AppType>("http://localhost", {
      fetch: (input: string | URL | Request, init?: RequestInit) => app.fetch(new Request(input, init)),
    });
    const res = await client.restaurants.$get({ query: { limit: "3" } });
    const body = await res.json();
    if (res.status === 200 && "items" in body) {
      expectTypeOf(body.items[0]!.health.average).toEqualTypeOf<number | null>();
      expectTypeOf(body.nextCursor).toEqualTypeOf<string | null>();
      expect(body.items).toHaveLength(3);
    } else {
      throw new Error("expected 200");
    }
    const detail = await client.restaurants[":id"].$get({ param: { id: idOf["r-2"]! } });
    expect(detail.status).toBe(200);
    const pick = await client.restaurants.pick.$get({ query: {} });
    expect(pick.status).toBe(200);
  });
});
