import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import {
  DphCircuitOpenError,
  DphDisabledError,
  DphLayoutError,
  DphPageCapError,
  DphRequestError,
  type DphRecord,
  type DphSource,
} from "@askkevin/providers";
import type { Inspection } from "@askkevin/core";
import { schema, type Db } from "../src/index.ts";
import { runIngest } from "../src/ingest.ts";
import { createTestDb } from "./harness.ts";

const { establishment, inspection, ingestRun, ingestCursor } = schema;

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => {
  ({ db, close } = await createTestDb());
});
afterAll(async () => {
  await close?.();
});
beforeEach(async () => {
  await db.execute(sql`truncate establishment, ingest_run, ingest_cursor cascade`);
});

const rec = (dphId: string, city: string, county: string, over: Partial<DphRecord> = {}): DphRecord => ({
  dphId,
  name: `Place ${dphId}`,
  address: "1 Main St",
  city,
  county,
  type: "Food Service",
  lastInspectedOn: "2026-10-01",
  ...over,
});

interface Fake extends DphSource {
  pageCalls: string[];
  inspCalls: string[];
  pages: Record<string, (DphRecord[] | Error)[]>;
  insp: Record<string, Inspection[]>;
}

function fakeDph(pages: Record<string, (DphRecord[] | Error)[]>, insp: Record<string, Inspection[]> = {}): Fake {
  const f: Fake = {
    pageCalls: [],
    inspCalls: [],
    pages,
    insp,
    async listEstablishmentsPage(county, page) {
      f.pageCalls.push(`${county}:${page}`);
      const p = f.pages[county]?.[page];
      if (p instanceof Error) throw p;
      return p ?? [];
    },
    async listEstablishments() {
      throw new Error("not used");
    },
    async getInspections(id) {
      f.inspCalls.push(id);
      return f.insp[id] ?? [{ id: `i-${id}`, inspectedOn: "2026-10-01", score: 95 }];
    },
  };
  return f;
}

const NOW = new Date("2026-11-01T12:00:00Z");
const only = (counties: string[]) => ({ counties });

async function rows() {
  return db.select().from(establishment).orderBy(establishment.dphId);
}

describe("filtering", () => {
  it("keeps Alpharetta/Dunwoody, drops Atlanta/Decatur/non-restaurants, only fetches inspections for kept", async () => {
    const dph = fakeDph({
      Fulton: [[rec("f1", "ALPHARETTA", "Fulton"), rec("f2", "ATLANTA", "Fulton")]],
      DeKalb: [
        [
          rec("d1", "DUNWOODY", "DeKalb"),
          rec("d2", "DECATUR", "DeKalb"),
          rec("d3", "DUNWOODY", "DeKalb", { name: "DUNWOODY HIGH SCHOOL" }),
          rec("d4", "DUNWOODY", "DeKalb", { type: "Temporary Food Service" }),
        ],
      ],
    });
    const r = await runIngest({ db, dph, now: NOW, counties: ["Fulton", "DeKalb"] });
    expect(r).toMatchObject({ upserted: 2, skipped: 4, failedCounties: [], done: true });
    const got = await rows();
    expect(got.map((x) => [x.dphId, x.area, x.county])).toEqual([
      ["d1", "dunwoody", "DeKalb"],
      ["f1", "north-fulton", "Fulton"],
    ]);
    expect(got[0]).toMatchObject({ lat: null, lng: null, googlePlaceId: null, yelpId: null });
    expect(dph.inspCalls.sort()).toEqual(["d1", "f1"]);
  });
});

describe("upsert", () => {
  it("is idempotent, sets updated_at, never deletes unseen rows", async () => {
    await db.insert(establishment).values({ dphId: "old", name: "Old", address: "x", city: "Roswell", county: "Fulton" });
    const mk = () => fakeDph({ Cobb: [[rec("c1", "MARIETTA", "Cobb"), rec("c2", "ACWORTH", "Cobb")]] });
    await runIngest({ db, dph: mk(), now: NOW, ...only(["Cobb"]) });
    const first = await rows();
    const insp1 = await db.select().from(inspection);
    const later = new Date("2026-11-02T12:00:00Z");
    await runIngest({ db, dph: mk(), now: later, ...only(["Cobb"]), cycleMinAgeDays: 0 });
    const second = await rows();
    const insp2 = await db.select().from(inspection);
    expect(second.map((r) => r.id)).toEqual(first.map((r) => r.id));
    expect(second.map((r) => r.dphId)).toEqual(["c1", "c2", "old"]);
    expect(second.find((r) => r.dphId === "c1")!.updatedAt.toISOString()).toBe(later.toISOString());
    expect(second.find((r) => r.dphId === "old")!.updatedAt.getTime()).not.toBe(later.getTime());
    expect(insp2.map((i) => i.id).sort()).toEqual(insp1.map((i) => i.id).sort());
    const c1 = first.find((r) => r.dphId === "c1")!;
    expect(c1).toMatchObject({ area: "cobb", city: "MARIETTA", dphLastInspectedOn: "2026-10-01", type: "Food Service" });
  });

  it("stores inspections with grade, null violations and the portal source url", async () => {
    const dph = fakeDph(
      { Cobb: [[rec("c1", "MARIETTA", "Cobb")]] },
      {
        c1: [
          { id: "a", inspectedOn: "2026-10-01", score: 95 },
          { id: "b", inspectedOn: "2026-04-01", score: 85 },
          { id: "c", inspectedOn: "2025-04-01", score: 72 },
          { id: "d", inspectedOn: "2024-04-01", score: 50 },
          { id: "dup", inspectedOn: "2024-04-01", score: 50 },
        ],
      },
    );
    await runIngest({ db, dph, now: NOW, ...only(["Cobb"]) });
    const got = await db.select().from(inspection).orderBy(inspection.inspectedOn);
    expect(got.map((i) => [i.inspectedOn, i.score, i.grade])).toEqual([
      ["2024-04-01", 50, "F"],
      ["2025-04-01", 72, "C"],
      ["2026-04-01", 85, "B"],
      ["2026-10-01", 95, "A"],
    ]);
    expect(got.every((i) => i.violations === null)).toBe(true);
    expect(got[0]!.sourceUrl).toBe("https://ga.healthinspections.us/stateofgeorgia/");
  });

  it("stores duplicate dphIds across pages once", async () => {
    const dph = fakeDph({ Cobb: [[rec("c1", "MARIETTA", "Cobb")], [rec("c1", "MARIETTA", "Cobb"), rec("c2", "MARIETTA", "Cobb")]] });
    const r = await runIngest({ db, dph, now: NOW, ...only(["Cobb"]) });
    expect(r.upserted).toBe(2);
    expect(await rows()).toHaveLength(2);
    expect(dph.inspCalls.filter((x) => x === "c1")).toHaveLength(1);
  });
});

describe("inspection refetch", () => {
  const pages = (last: string | null) => ({ Cobb: [[rec("c1", "MARIETTA", "Cobb", { lastInspectedOn: last })]] });

  it("skips when last-inspection date unchanged, refetches when changed", async () => {
    const a = fakeDph(pages("2026-10-01"));
    await runIngest({ db, dph: a, now: NOW, ...only(["Cobb"]) });
    expect(a.inspCalls).toEqual(["c1"]);

    const b = fakeDph(pages("2026-10-01"));
    await runIngest({ db, dph: b, now: NOW, ...only(["Cobb"]), cycleMinAgeDays: 0 });
    expect(b.inspCalls).toEqual([]);

    const c = fakeDph(pages("2026-10-20"));
    await runIngest({ db, dph: c, now: NOW, ...only(["Cobb"]), cycleMinAgeDays: 0 });
    expect(c.inspCalls).toEqual(["c1"]);
    expect((await rows())[0]!.dphLastInspectedOn).toBe("2026-10-20");
  });

  it("refetches when no inspections are stored", async () => {
    await runIngest({ db, dph: fakeDph(pages("2026-10-01")), now: NOW, ...only(["Cobb"]) });
    await db.delete(inspection);
    const b = fakeDph(pages("2026-10-01"));
    await runIngest({ db, dph: b, now: NOW, ...only(["Cobb"]), cycleMinAgeDays: 0 });
    expect(b.inspCalls).toEqual(["c1"]);
    expect(await db.select().from(inspection)).toHaveLength(1);
  });

  it("does not lose change detection when getInspections fails", async () => {
    await runIngest({ db, dph: fakeDph(pages("2026-10-01")), now: NOW, ...only(["Cobb"]) });
    const bad = fakeDph(pages("2026-10-20"));
    bad.getInspections = async () => {
      throw new DphRequestError("boom", 500);
    };
    const r = await runIngest({ db, dph: bad, now: NOW, ...only(["Cobb"]), cycleMinAgeDays: 0 });
    expect(r.failedCounties).toEqual(["Cobb"]);
    expect((await rows())[0]!.dphLastInspectedOn).toBe("2026-10-01");
  });
});

describe("budget and cursor", () => {
  const manyPages = () => ({
    Cobb: [[rec("c1", "MARIETTA", "Cobb")], [rec("c2", "MARIETTA", "Cobb")], [rec("c3", "MARIETTA", "Cobb")]],
  });

  it("persists the cursor on budget exhaustion and resumes at next_page", async () => {
    let t = 0;
    const clock = () => (t += 100); // each check advances 100ms
    const dph = fakeDph(manyPages());
    const r1 = await runIngest({ db, dph, now: NOW, ...only(["Cobb"]), budgetMs: 250, nowMs: clock });
    expect(r1.done).toBe(false);
    expect(r1.pagesFetched).toBeGreaterThan(0);
    expect(r1.pagesFetched).toBeLessThan(4);
    const [cur] = await db.select().from(ingestCursor);
    expect(cur).toMatchObject({ county: "Cobb", nextPage: r1.pagesFetched, completedAt: null });

    const dph2 = fakeDph(manyPages());
    const r2 = await runIngest({ db, dph: dph2, now: NOW, ...only(["Cobb"]) });
    expect(dph2.pageCalls[0]).toBe(`Cobb:${r1.pagesFetched}`);
    expect(r2.done).toBe(true);
    expect(await rows()).toHaveLength(3);
    const [cur2] = await db.select().from(ingestCursor);
    expect(cur2!.completedAt?.toISOString()).toBe(NOW.toISOString());
  });

  it("fetches nothing when the budget is already spent", async () => {
    const dph = fakeDph(manyPages());
    const r = await runIngest({ db, dph, now: NOW, ...only(["Cobb"]), budgetMs: 0 });
    expect(r.pagesFetched).toBe(0);
    expect(r.done).toBe(false);
  });

  it("skips a completed county until cycleMinAgeDays elapse, then starts over at page 0", async () => {
    await runIngest({ db, dph: fakeDph(manyPages()), now: NOW, ...only(["Cobb"]) });
    const soon = fakeDph(manyPages());
    const r = await runIngest({ db, dph: soon, now: new Date("2026-11-05T12:00:00Z"), ...only(["Cobb"]) });
    expect(soon.pageCalls).toEqual([]);
    expect(r).toMatchObject({ done: true, pagesFetched: 0, upserted: 0 });

    const later = fakeDph(manyPages());
    await runIngest({ db, dph: later, now: new Date("2026-11-07T12:00:00Z"), ...only(["Cobb"]) });
    expect(later.pageCalls[0]).toBe("Cobb:0");
    const [cur] = await db.select().from(ingestCursor);
    expect(cur!.cycleStartedAt.toISOString()).toBe("2026-11-07T12:00:00.000Z");
  });

  it("defaults to the five counties in order", async () => {
    const dph = fakeDph({});
    await runIngest({ db, dph, now: NOW });
    expect(dph.pageCalls.map((c) => c.split(":")[0])).toEqual(["Cherokee", "Forsyth", "Cobb", "Fulton", "DeKalb"]);
  });
});

describe("errors", () => {
  it.each([
    ["layout", new DphLayoutError("x")],
    ["request", new DphRequestError("x", 500)],
    ["page cap", new DphPageCapError([], 5)],
  ])("a county throwing %s is reported, untouched, others continue", async (_n, err) => {
    await runIngest({ db, dph: fakeDph({ Cobb: [[rec("c1", "MARIETTA", "Cobb")]] }), now: NOW, ...only(["Cobb"]) });
    const before = await rows();
    const dph = fakeDph({ Cobb: [err], Forsyth: [[rec("s1", "CUMMING", "Forsyth")]] });
    const r = await runIngest({ db, dph, now: NOW, counties: ["Cobb", "Forsyth"], cycleMinAgeDays: 0 });
    expect(r.failedCounties).toEqual(["Cobb"]);
    expect(r.done).toBe(false);
    const after = await rows();
    expect(after.find((x) => x.dphId === "c1")).toEqual(before[0]);
    expect(after.map((x) => x.dphId)).toEqual(["c1", "s1"]);
    const cur = await db.select().from(ingestCursor).where(eq(ingestCursor.county, "Cobb"));
    expect(cur[0]!.completedAt).toBeNull();
  });

  it.each([
    ["disabled", new DphDisabledError()],
    ["circuit open", new DphCircuitOpenError(Date.now() + 1000)],
  ])("%s stops the whole run gracefully", async (_n, err) => {
    const dph = fakeDph({ Cherokee: [err], Forsyth: [[rec("s1", "CUMMING", "Forsyth")]] });
    const r = await runIngest({ db, dph, now: NOW, counties: ["Cherokee", "Forsyth"] });
    expect(r.done).toBe(false);
    expect(r.failedCounties).toEqual([]);
    expect(dph.pageCalls).toEqual(["Cherokee:0"]);
    const [run] = await db.select().from(ingestRun);
    expect(run!.status).toBe("stopped");
  });

  it("rethrows unexpected errors but still finalizes the run", async () => {
    const dph = fakeDph({ Cobb: [new TypeError("bug")] });
    dph.listEstablishmentsPage = async () => {
      throw new TypeError("bug");
    };
    await expect(runIngest({ db, dph, now: NOW, ...only(["Cobb"]) })).rejects.toThrow("bug");
    const [run] = await db.select().from(ingestRun);
    expect(run).toMatchObject({ status: "error", errorMessage: "bug" });
    expect(run!.finishedAt).not.toBeNull();
  });
});

describe("gaps", () => {
  it("a mid-county failure resumes at the stored next_page, not 0", async () => {
    const p = (id: string) => [rec(id, "MARIETTA", "Cobb")];
    const bad = fakeDph({ Cobb: [p("c1"), p("c2"), new DphRequestError("x", 500)] });
    const r1 = await runIngest({ db, dph: bad, now: NOW, ...only(["Cobb"]) });
    expect(r1.failedCounties).toEqual(["Cobb"]);
    expect((await db.select().from(ingestCursor))[0]!.nextPage).toBe(2);
    const good = fakeDph({ Cobb: [p("c1"), p("c2"), p("c3")] });
    const r2 = await runIngest({ db, dph: good, now: NOW, ...only(["Cobb"]) });
    expect(good.pageCalls[0]).toBe("Cobb:2");
    expect(r2.done).toBe(true);
    expect(await rows()).toHaveLength(3);
  });

  it("null vs null lastInspectedOn does not trigger a refetch", async () => {
    const mk = () => fakeDph({ Cobb: [[rec("c1", "MARIETTA", "Cobb", { lastInspectedOn: null })]] });
    await runIngest({ db, dph: mk(), now: NOW, ...only(["Cobb"]) });
    const b = mk();
    await runIngest({ db, dph: b, now: NOW, ...only(["Cobb"]), cycleMinAgeDays: 0 });
    expect(b.inspCalls).toEqual([]);
  });

  it("a changed-date refetch leaves no duplicate inspection rows", async () => {
    const insp = { c1: [{ id: "a", inspectedOn: "2026-10-01", score: 95 }, { id: "b", inspectedOn: "2026-04-01", score: 85 }] };
    const mk = (last: string) => fakeDph({ Cobb: [[rec("c1", "MARIETTA", "Cobb", { lastInspectedOn: last })]] }, insp);
    await runIngest({ db, dph: mk("2026-10-01"), now: NOW, ...only(["Cobb"]) });
    const b = mk("2026-10-20");
    await runIngest({ db, dph: b, now: NOW, ...only(["Cobb"]), cycleMinAgeDays: 0 });
    expect(b.inspCalls).toEqual(["c1"]);
    expect(await db.select().from(inspection)).toHaveLength(2);
  });
});

describe("ingest_run", () => {
  it("records every run", async () => {
    const dph = fakeDph({ Cobb: [[rec("c1", "MARIETTA", "Cobb"), rec("c2", "X", "Fulton")]], Fulton: [new DphLayoutError("x")] });
    await runIngest({ db, dph, now: NOW, counties: ["Cobb", "Fulton"] });
    const runs = await db.select().from(ingestRun);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ upserted: 1, skipped: 1, failedCounties: ["Fulton"], status: "partial" });
    expect(runs[0]!.startedAt.toISOString()).toBe(NOW.toISOString());
    expect(runs[0]!.finishedAt).not.toBeNull();
    await runIngest({ db, dph: fakeDph({}), now: NOW, counties: ["Cobb"] });
    expect(await db.select().from(ingestRun)).toHaveLength(2);
  });
});
