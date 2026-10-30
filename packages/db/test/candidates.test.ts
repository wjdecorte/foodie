import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { schema, type Db } from "../src/index.ts";
import { InvalidCursorError, encodeCursor, getCandidateById, queryCandidates } from "../src/candidates.ts";
import { createTestDb } from "./harness.ts";

type Seed = Partial<typeof schema.establishment.$inferInsert> & { dphId: string };

let db: Db;
let close: () => Promise<void>;
const ids: Record<string, string> = {};

async function seed(s: Seed): Promise<string> {
  const [row] = await db
    .insert(schema.establishment)
    .values({
      name: s.dphId,
      address: "1 Main St",
      city: "Alpharetta",
      county: "Fulton",
      area: "north-fulton",
      lat: 34.0754,
      lng: -84.2941,
      ...s,
    })
    .returning({ id: schema.establishment.id });
  ids[s.dphId] = row!.id;
  return row!.id;
}

const all = { limit: 200 };
const names = async (f: Parameters<typeof queryCandidates>[1]) =>
  (await queryCandidates(db, f, all)).rows.map((r) => r.establishment.dphId).sort();

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  await db.insert(schema.cuisineTag).values([{ slug: "thai" }, { slug: "pizza" }, { slug: "bbq" }]);
  await seed({ dphId: "alpharetta", city: "Alpharetta", lat: 34.0754, lng: -84.2941 });
  await seed({ dphId: "roswell", city: "Roswell", lat: 34.0232, lng: -84.3616 }); // ~5 mi from alpharetta
  await seed({
    dphId: "dunwoody",
    city: "Dunwoody",
    county: "DeKalb",
    area: "dunwoody",
    lat: 33.9462,
    lng: -84.3346,
    googlePlaceId: "g1",
  });
  await seed({ dphId: "atlanta", city: "Atlanta", county: "Fulton", area: null, lat: 33.749, lng: -84.388 });
  await seed({ dphId: "marietta", city: "marietta", county: "Cobb", area: "cobb", lat: 33.9526, lng: -84.5499 });
  // area set but not yet matched to a Google place: no coordinates
  await seed({ dphId: "no-coords", lat: null, lng: null });
  await seed({ dphId: "half-coords", lat: 34.0, lng: null });
  await db.insert(schema.establishmentCuisine).values([
    { establishmentId: ids["alpharetta"]!, cuisineSlug: "thai" },
    { establishmentId: ids["roswell"]!, cuisineSlug: "pizza" },
    { establishmentId: ids["dunwoody"]!, cuisineSlug: "bbq" },
  ]);
  await db.insert(schema.inspection).values([
    { establishmentId: ids["alpharetta"]!, inspectedOn: "2024-01-10", score: 90, grade: "A", sourceUrl: "u" },
    { establishmentId: ids["alpharetta"]!, inspectedOn: "2025-06-01", score: 95, grade: "A", sourceUrl: "u" },
    { establishmentId: ids["alpharetta"]!, inspectedOn: "2023-03-05", score: 85, grade: "B", sourceUrl: "u" },
    { establishmentId: ids["roswell"]!, inspectedOn: "2025-02-02", score: 70, grade: "C", sourceUrl: "u" },
  ]);
});

afterAll(async () => {
  await close?.();
});

describe("queryCandidates filters", () => {
  it("excludes rows with NULL lat or lng; unmatched rows with coordinates stay", async () => {
    const n = await names({});
    expect(n).not.toContain("no-coords");
    expect(n).not.toContain("half-coords");
    expect(n).toContain("alpharetta"); // no google/yelp id, but has coordinates
    expect(await names({ areas: ["north-fulton"] })).toEqual(["alpharetta", "roswell"]);
  });

  it("never returns null-area rows, even with no filter", async () => {
    const n = await names({});
    expect(n).not.toContain("atlanta");
    expect(n).toEqual(["alpharetta", "dunwoody", "marietta", "roswell"]);
    expect(await names({ city: "atlanta" })).toEqual([]);
    expect(await names({ near: { lat: 33.749, lng: -84.388, radiusMi: 1 } })).toEqual([]);
  });

  it("returns unmatched restaurants", async () => {
    expect(await names({})).toContain("alpharetta");
  });

  it("filters by area", async () => {
    expect(await names({ areas: ["dunwoody"] })).toEqual(["dunwoody"]);
    expect(await names({ areas: ["north-fulton"] })).toEqual(["alpharetta", "roswell"]);
    expect(await names({ areas: ["dunwoody", "cobb"] })).toEqual(["dunwoody", "marietta"]);
  });

  it("filters by city case-insensitively", async () => {
    expect(await names({ city: "ROSWELL" })).toEqual(["roswell"]);
    expect(await names({ city: "Marietta" })).toEqual(["marietta"]);
  });

  it("filters by radius", async () => {
    const near = { lat: 34.0754, lng: -84.2941 };
    expect(await names({ near: { ...near, radiusMi: 1 } })).toEqual(["alpharetta"]);
    expect(await names({ near: { ...near, radiusMi: 7 } })).toEqual(["alpharetta", "roswell"]);
    expect(await names({ near: { ...near, radiusMi: 25 } })).toEqual([
      "alpharetta",
      "dunwoody",
      "marietta",
      "roswell",
    ]);
  });

  it("filters by bounds, inclusive", async () => {
    expect(await names({ bounds: { n: 34.1, s: 34.0, e: -84.2, w: -84.4 } })).toEqual([
      "alpharetta",
      "roswell",
    ]);
    expect(await names({ bounds: { n: 34.0754, s: 34.0754, e: -84.2941, w: -84.2941 } })).toEqual([
      "alpharetta",
    ]);
  });

  it("filters by cuisine (OR, case-insensitive)", async () => {
    expect(await names({ cuisines: ["THAI"] })).toEqual(["alpharetta"]);
    expect(await names({ cuisines: ["Thai", "bbq"] })).toEqual(["alpharetta", "dunwoody"]);
    expect(await names({ cuisines: ["sushi"] })).toEqual([]);
  });

  it("treats empty arrays as no filter", async () => {
    expect(await names({ areas: [], cuisines: [] })).toEqual(await names({}));
  });
});

describe("queryCandidates mapping and inspections", () => {
  it("maps establishment fields and loads inspections newest-first per establishment", async () => {
    const { rows } = await queryCandidates(db, { areas: ["north-fulton"] }, all);
    const a = rows.find((r) => r.establishment.dphId === "alpharetta")!;
    expect(a.establishment).toMatchObject({
      id: ids["alpharetta"],
      area: "north-fulton",
      googlePlaceId: null,
      yelpId: null,
      matchConfidence: null,
      coordsRefreshedAt: null,
    });
    expect(a.inspections.map((i) => [i.inspectedOn, i.score])).toEqual([
      ["2025-06-01", 95],
      ["2024-01-10", 90],
      ["2023-03-05", 85],
    ]);
    expect(Object.keys(a.inspections[0]!).sort()).toEqual(["id", "inspectedOn", "score"]);
    const r = rows.find((x) => x.establishment.dphId === "roswell")!;
    expect(r.inspections.map((i) => i.score)).toEqual([70]);
    const d = (await queryCandidates(db, { areas: ["dunwoody"] }, all)).rows[0]!;
    expect(d.inspections).toEqual([]);
    expect(d.establishment.googlePlaceId).toBe("g1");
  });

  it("maps coordsRefreshedAt to an ISO string", async () => {
    await seed({ dphId: "refreshed", area: "forsyth", coordsRefreshedAt: new Date("2025-01-02T03:04:05Z") });
    const { rows } = await queryCandidates(db, { areas: ["forsyth"] }, all);
    expect(rows[0]!.establishment.coordsRefreshedAt).toBe("2025-01-02T03:04:05.000Z");
  });
});

describe("queryCandidates paging", () => {
  it("returns empty result with null cursor", async () => {
    expect(await queryCandidates(db, { cuisines: ["nope"] }, { limit: 10 })).toEqual({
      rows: [],
      nextCursor: null,
    });
  });

  it("pages through every row exactly once", async () => {
    for (let i = 0; i < 25; i++) await seed({ dphId: `p${i}`, area: "cherokee" });
    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const res = await queryCandidates(db, { areas: ["cherokee"] }, { ...(cursor ? { cursor } : {}), limit: 10 });
      expect(res.rows.length).toBeLessThanOrEqual(10);
      seen.push(...res.rows.map((r) => r.establishment.id));
      cursor = res.nextCursor ?? undefined;
      pages++;
    } while (cursor);
    expect(pages).toBe(3);
    expect(seen).toHaveLength(25);
    expect(new Set(seen).size).toBe(25);
    expect(seen).toEqual([...seen].sort());
  });

  it("returns null cursor when the page exactly exhausts results", async () => {
    const res = await queryCandidates(db, { areas: ["cherokee"] }, { limit: 25 });
    expect(res.rows).toHaveLength(25);
    expect(res.nextCursor).toBeNull();
  });

  it("clamps limit to 1..200", async () => {
    expect((await queryCandidates(db, {}, { limit: 0 })).rows).toHaveLength(1);
    expect((await queryCandidates(db, {}, { limit: -5 })).rows).toHaveLength(1);
    expect((await queryCandidates(db, {}, { limit: 3 })).rows).toHaveLength(3);
    expect((await queryCandidates(db, {}, { limit: 100000 })).rows.length).toBeLessThanOrEqual(200);
    expect((await queryCandidates(db, {}, { limit: 2.7 })).rows).toHaveLength(2);
  });

  it("throws InvalidCursorError on bad cursors", async () => {
    await expect(queryCandidates(db, {}, { cursor: "!!!", limit: 5 })).rejects.toBeInstanceOf(InvalidCursorError);
    const notUuid = Buffer.from("hello").toString("base64url");
    await expect(queryCandidates(db, {}, { cursor: notUuid, limit: 5 })).rejects.toBeInstanceOf(InvalidCursorError);
    await expect(queryCandidates(db, {}, { cursor: "", limit: 5 })).resolves.toBeDefined();
  });
});

describe("getCandidateById", () => {
  it("returns the establishment with all inspections newest first", async () => {
    const r = await getCandidateById(db, ids["alpharetta"]!);
    expect(r?.establishment.dphId).toBe("alpharetta");
    expect(r?.inspections.map((i) => i.inspectedOn)).toEqual(["2025-06-01", "2024-01-10", "2023-03-05"]);
  });

  it("returns null for unknown ids, malformed ids, and non-candidates", async () => {
    expect(await getCandidateById(db, "00000000-0000-4000-8000-000000000000")).toBeNull();
    expect(await getCandidateById(db, "not-a-uuid")).toBeNull();
    expect(await getCandidateById(db, ids["atlanta"]!)).toBeNull(); // null area
    expect(await getCandidateById(db, ids["no-coords"]!)).toBeNull();
    expect(await getCandidateById(db, ids["half-coords"]!)).toBeNull();
  });
});

describe("encodeCursor", () => {
  it("round-trips with queryCandidates", async () => {
    const page = await queryCandidates(db, {}, { limit: 1 });
    const first = page.rows[0]!.establishment.id;
    const second = await queryCandidates(db, {}, { limit: 1, cursor: encodeCursor(first) });
    expect(second.rows[0]!.establishment.id > first).toBe(true);
  });
});
