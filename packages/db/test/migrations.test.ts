import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { eq, sql } from "drizzle-orm";
import { createTestDb } from "./harness.ts";
import { migrate } from "../src/migrate.ts";
import { schema, type Db } from "../src/index.ts";

const {
  establishment,
  inspection,
  cuisineTag,
  establishmentCuisine,
  shortlist,
  shortlistItem,
  shareToken,
  matchReview,
} = schema;

let db: Db;
let close: () => Promise<void>;

beforeAll(async () => {
  ({ db, close } = await createTestDb());
});
afterAll(async () => {
  await close?.();
});

let n = 0;
async function newEstablishment(over: Partial<typeof establishment.$inferInsert> = {}) {
  n += 1;
  const [row] = await db
    .insert(establishment)
    .values({
      dphId: `dph-${n}-${Math.random()}`,
      name: "Test Diner",
      address: "1 Main St",
      city: "Roswell",
      county: "Fulton",
      lat: 34.02,
      lng: -84.36,
      ...over,
    })
    .returning();
  return row!;
}

async function tableNames(): Promise<string[]> {
  const res = await db.execute(
    sql`select table_name from information_schema.tables where table_schema = 'public' order by table_name`,
  );
  return res.rows.map((r) => String(r["table_name"]));
}

async function rejects(p: Promise<unknown>, code: string) {
  try {
    await p;
  } catch (err) {
    const e = err as { code?: string; cause?: { code?: string } };
    expect(e.cause?.code ?? e.code).toBe(code);
    return;
  }
  throw new Error("expected rejection");
}

describe("migrations", () => {
  it("applies to an empty database and creates all tables", async () => {
    const names = await tableNames();
    for (const t of [
      "establishment",
      "inspection",
      "cuisine_tag",
      "establishment_cuisine",
      "shortlist",
      "shortlist_item",
      "share_token",
      "match_review",
    ]) {
      expect(names).toContain(t);
    }
  });

  it("creates the ingest tables", async () => {
    const names = await tableNames();
    expect(names).toContain("ingest_run");
    expect(names).toContain("ingest_cursor");
  });

  it("drizzle-kit generate reports no schema changes", () => {
    // Run against a scratch copy (inside the package so modules resolve) so a failure
    // can never write a migration into the checkout.
    const pkg = fileURLToPath(new URL("..", import.meta.url));
    const tmp = mkdtempSync(path.join(pkg, ".tmp-drizzle-"));
    try {
      cpSync(path.join(pkg, "migrations"), path.join(tmp, "migrations"), { recursive: true });
      mkdirSync(path.join(tmp, "src"));
      cpSync(path.join(pkg, "src", "schema.ts"), path.join(tmp, "src", "schema.ts"));
      cpSync(path.join(pkg, "drizzle.config.ts"), path.join(tmp, "drizzle.config.ts"));
      const out = execFileSync("pnpm", ["exec", "drizzle-kit", "generate"], { cwd: tmp, encoding: "utf8" });
      expect(out).toContain("No schema changes");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("is a no-op when run twice", async () => {
    const before = await tableNames();
    await migrate(db);
    expect(await tableNames()).toEqual(before);
  });
});

describe("constraints", () => {
  it("rejects duplicate dph_id", async () => {
    const e = await newEstablishment({ dphId: "dup-dph" });
    expect(e.id).toBeTruthy();
    await rejects(newEstablishment({ dphId: "dup-dph" }), "23505");
  });

  it("rejects duplicate (establishment_id, inspected_on, score)", async () => {
    const e = await newEstablishment();
    const row = {
      establishmentId: e.id,
      inspectedOn: "2026-01-01",
      score: 90,
      grade: "A",
      sourceUrl: "https://example.test/x",
    };
    await db.insert(inspection).values(row);
    await rejects(db.insert(inspection).values(row), "23505");
    await db.insert(inspection).values({ ...row, score: 91 });
  });

  it("rejects scores outside 0-100", async () => {
    const e = await newEstablishment();
    const row = {
      establishmentId: e.id,
      inspectedOn: "2026-02-01",
      grade: "A",
      sourceUrl: "https://example.test/x",
    };
    await rejects(db.insert(inspection).values({ ...row, score: 101 }), "23514");
    await rejects(db.insert(inspection).values({ ...row, score: -1 }), "23514");
    await db.insert(inspection).values({ ...row, score: 0 });
    await db.insert(inspection).values({ ...row, inspectedOn: "2026-02-02", score: 100 });
  });

  it("rejects share_token for the same shortlist twice", async () => {
    const [s] = await db.insert(shortlist).values({ userId: "u1", name: "Faves" }).returning();
    await db.insert(shareToken).values({ token: "tok-a", shortlistId: s!.id });
    await rejects(db.insert(shareToken).values({ token: "tok-b", shortlistId: s!.id }), "23505");
    expect((await db.select().from(shareToken).where(eq(shareToken.shortlistId, s!.id)))[0]!.revokedAt).toBeNull();
  });
});

describe("cascades", () => {
  it("deleting an establishment removes dependents", async () => {
    const e = await newEstablishment();
    await db.insert(inspection).values({
      establishmentId: e.id,
      inspectedOn: "2026-03-01",
      score: 95,
      grade: "A",
      sourceUrl: "https://example.test/x",
    });
    await db.insert(cuisineTag).values({ slug: "thai" }).onConflictDoNothing();
    await db.insert(establishmentCuisine).values({ establishmentId: e.id, cuisineSlug: "thai" });
    const [s] = await db.insert(shortlist).values({ userId: "u2", name: "L" }).returning();
    await db.insert(shortlistItem).values({ shortlistId: s!.id, establishmentId: e.id, position: 0 });
    await db.insert(matchReview).values({
      establishmentId: e.id,
      provider: "google",
      candidateId: "g1",
      candidateName: "X",
      candidateAddress: "Y",
      score: 0.5,
    });
    const [mr] = await db.select().from(matchReview).where(eq(matchReview.establishmentId, e.id));
    expect(mr!.status).toBe("pending");
    await rejects(
      db.insert(matchReview).values({
        establishmentId: e.id,
        provider: "google",
        candidateId: "g1",
        candidateName: "X",
        candidateAddress: "Y",
        score: 0.5,
      }),
      "23505",
    );

    await db.delete(establishment).where(eq(establishment.id, e.id));

    expect(await db.select().from(inspection).where(eq(inspection.establishmentId, e.id))).toHaveLength(0);
    expect(await db.select().from(establishmentCuisine).where(eq(establishmentCuisine.establishmentId, e.id))).toHaveLength(0);
    expect(await db.select().from(shortlistItem).where(eq(shortlistItem.establishmentId, e.id))).toHaveLength(0);
    expect(await db.select().from(matchReview).where(eq(matchReview.establishmentId, e.id))).toHaveLength(0);
    // the shortlist itself survives
    expect(await db.select().from(shortlist).where(eq(shortlist.id, s!.id))).toHaveLength(1);
  });

  it("deleting a shortlist removes items and token", async () => {
    const e = await newEstablishment();
    const [s] = await db.insert(shortlist).values({ userId: "u3", name: "L" }).returning();
    await db.insert(shortlistItem).values({ shortlistId: s!.id, establishmentId: e.id, position: 0 });
    await db.insert(shareToken).values({ token: "tok-c", shortlistId: s!.id });
    await db.delete(shortlist).where(eq(shortlist.id, s!.id));
    expect(await db.select().from(shortlistItem).where(eq(shortlistItem.shortlistId, s!.id))).toHaveLength(0);
    expect(await db.select().from(shareToken).where(eq(shareToken.shortlistId, s!.id))).toHaveLength(0);
  });
});

describe("location", () => {
  it("generated geography column round-trips lat/lng", async () => {
    const e = await newEstablishment({ lat: 34.0754, lng: -84.2941 });
    const res = await db.execute(
      sql`select ST_X(location::geometry) as x, ST_Y(location::geometry) as y, ST_SRID(location::geometry) as srid from establishment where id = ${e.id}`,
    );
    const r = res.rows[0]!;
    expect(Number(r["x"])).toBeCloseTo(-84.2941, 9);
    expect(Number(r["y"])).toBeCloseTo(34.0754, 9);
    expect(Number(r["srid"])).toBe(4326);
  });

  it("follows lat/lng updates", async () => {
    const e = await newEstablishment();
    await db.update(establishment).set({ lat: 33.9, lng: -84.3 }).where(eq(establishment.id, e.id));
    const res = await db.execute(sql`select ST_Y(location::geometry) as y from establishment where id = ${e.id}`);
    expect(Number(res.rows[0]!["y"])).toBeCloseTo(33.9, 9);
  });

  it("accepts NULL lat/lng and the generated location is then NULL", async () => {
    const e = await newEstablishment({ lat: null, lng: null });
    expect(e.lat).toBeNull();
    const res = await db.execute(sql`select location is null as isnull from establishment where id = ${e.id}`);
    expect(res.rows[0]!["isnull"]).toBe(true);
    await db.update(establishment).set({ lat: 33.9, lng: -84.3 }).where(eq(establishment.id, e.id));
    const res2 = await db.execute(sql`select location is null as isnull from establishment where id = ${e.id}`);
    expect(res2.rows[0]!["isnull"]).toBe(false);
  });

  it("selects location as an EWKB hex string through the custom type", async () => {
    const e = await newEstablishment();
    const [row] = await db.select({ loc: establishment.location }).from(establishment).where(eq(establishment.id, e.id));
    expect(typeof row!.loc).toBe("string");
  });
});
