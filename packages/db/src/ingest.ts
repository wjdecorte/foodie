// Resumable, time-budgeted DPH ingest. The portal serves 5 records per request at >= 1 s
// each, so a full crawl spans many cron invocations: per-county progress lives in
// `ingest_cursor`. Establishments are upserted by dph_id; lat/lng and google/yelp ids are
// left NULL here (filled by the match tasks). Rows not seen are never deleted.
//
// Operational notes:
// - A page or record that fails persistently stalls its county at that page: the county
//   lands in failedCounties / ingest_run.failed_counties on every run and the cursor stays
//   put. Alerting on that comes with the monitoring task.
// - A run killed by the platform (timeout) never finalizes, so its ingest_run row keeps
//   status 'running' and finished_at NULL.
// - Concurrent invocations are idempotent-safe (upserts by dph_id / inspection key; cursor
//   writes are last-writer-wins) but may repeat work; there is no overlap guard yet.
import { areaForCity, gradeFor } from "@askkevin/core";
import {
  DphCircuitOpenError,
  DphDisabledError,
  DphInputError,
  DphLayoutError,
  DphPageCapError,
  DphRequestError,
  type DphRecord,
  type DphSource,
} from "@askkevin/providers";
import { count, eq, sql } from "drizzle-orm";
import type { Db } from "./client.ts";
import { isRestaurantLike } from "./restaurant-types.ts";
import { establishment, ingestCursor, ingestRun, inspection } from "./schema.ts";

export const DEFAULT_COUNTIES = ["Cherokee", "Forsyth", "Cobb", "Fulton", "DeKalb"];
/** Generic official record link; per-establishment deep links are deferred. */
export const PORTAL_URL = "https://ga.healthinspections.us/stateofgeorgia/";
const DAY_MS = 86_400_000;

export interface RunIngestDeps {
  db: Db;
  dph: DphSource;
  now: Date;
  budgetMs?: number;
  counties?: string[];
  cycleMinAgeDays?: number;
  /** Injectable monotonic clock (ms) for the time budget. */
  nowMs?: () => number;
}

export interface RunIngestResult {
  upserted: number;
  skipped: number;
  failedCounties: string[];
  done: boolean;
  pagesFetched: number;
}

type Outcome = "complete" | "skipped" | "budget" | "failed" | "stopped";

export async function runIngest(deps: RunIngestDeps): Promise<RunIngestResult> {
  const { db, dph, now } = deps;
  const counties = deps.counties ?? DEFAULT_COUNTIES;
  const budgetMs = deps.budgetMs ?? 240_000;
  const minAgeMs = (deps.cycleMinAgeDays ?? 6) * DAY_MS;
  const clock = deps.nowMs ?? (() => Date.now());
  const t0 = clock();

  const [run] = await db
    .insert(ingestRun)
    .values({ startedAt: now, status: "running" })
    .returning({ id: ingestRun.id });
  const runId = run!.id;

  const result: RunIngestResult = { upserted: 0, skipped: 0, failedCounties: [], done: false, pagesFetched: 0 };
  const seen = new Set<string>();
  const outcomes: Outcome[] = [];
  let status = "error";
  let errorMessage: string | null = null;

  const finalize = async () => {
    await db
      .update(ingestRun)
      .set({
        finishedAt: new Date(now.getTime() + (clock() - t0)),
        upserted: result.upserted,
        skipped: result.skipped,
        failedCounties: result.failedCounties,
        status,
        errorMessage,
      })
      .where(eq(ingestRun.id, runId));
  };

  async function processRecord(r: DphRecord): Promise<void> {
    if (seen.has(r.dphId)) return;
    seen.add(r.dphId);
    const area = areaForCity(r.city, r.county);
    if (area === null || !isRestaurantLike(r.type, r.name)) {
      result.skipped += 1;
      return;
    }
    const [existing] = await db
      .select({ id: establishment.id, last: establishment.dphLastInspectedOn })
      .from(establishment)
      .where(eq(establishment.dphId, r.dphId));
    let needFetch = !existing || existing.last !== r.lastInspectedOn;
    if (existing && !needFetch) {
      const [c] = await db
        .select({ n: count() })
        .from(inspection)
        .where(eq(inspection.establishmentId, existing.id));
      needFetch = (c?.n ?? 0) === 0;
    }
    // Fetch before writing so a failure leaves the stored date unchanged (retry next run).
    const inspections = needFetch ? await dph.getInspections(r.dphId) : null;

    await db.transaction(async (tx) => {
      const fields = {
        name: r.name,
        address: r.address,
        city: r.city,
        county: r.county,
        area,
        type: r.type,
        dphLastInspectedOn: r.lastInspectedOn,
        updatedAt: now,
      };
      const [est] = await tx
        .insert(establishment)
        .values({ dphId: r.dphId, ...fields })
        .onConflictDoUpdate({ target: establishment.dphId, set: fields })
        .returning({ id: establishment.id });
      if (inspections && inspections.length > 0) {
        const byKey = new Map<string, typeof inspection.$inferInsert>();
        for (const i of inspections) {
          byKey.set(`${i.inspectedOn}|${i.score}`, {
            establishmentId: est!.id,
            inspectedOn: i.inspectedOn,
            score: i.score,
            grade: gradeFor(i.score),
            violations: null,
            sourceUrl: PORTAL_URL,
          });
        }
        await tx
          .insert(inspection)
          .values([...byKey.values()])
          .onConflictDoUpdate({
            target: [inspection.establishmentId, inspection.inspectedOn, inspection.score],
            set: { grade: sql`excluded.grade`, sourceUrl: sql`excluded.source_url` },
          });
      }
    });
    result.upserted += 1;
  }

  async function crawl(county: string): Promise<Outcome> {
    const [cur] = await db.select().from(ingestCursor).where(eq(ingestCursor.county, county));
    if (cur?.completedAt && now.getTime() - cur.completedAt.getTime() < minAgeMs) return "skipped";
    let page = cur && !cur.completedAt ? cur.nextPage : 0;
    if (!cur || cur.completedAt) {
      await saveCursor(county, now, 0, null);
    }
    const cycleStartedAt = cur && !cur.completedAt ? cur.cycleStartedAt : now;
    for (;;) {
      if (clock() - t0 >= budgetMs) return "budget";
      try {
        const records = await dph.listEstablishmentsPage(county, page);
        result.pagesFetched += 1;
        if (records.length === 0) {
          await saveCursor(county, cycleStartedAt, page, now);
          return "complete";
        }
        for (const r of records) await processRecord(r);
      } catch (err) {
        if (err instanceof DphDisabledError || err instanceof DphCircuitOpenError) return "stopped";
        if (
          err instanceof DphLayoutError ||
          err instanceof DphRequestError ||
          err instanceof DphPageCapError ||
          err instanceof DphInputError
        ) {
          result.failedCounties.push(county);
          return "failed";
        }
        throw err;
      }
      page += 1;
      await saveCursor(county, cycleStartedAt, page, null);
    }
  }

  async function saveCursor(county: string, cycleStartedAt: Date, nextPage: number, completedAt: Date | null) {
    const v = { cycleStartedAt, nextPage, completedAt, updatedAt: now };
    await db.insert(ingestCursor).values({ county, ...v }).onConflictDoUpdate({ target: ingestCursor.county, set: v });
  }

  try {
    for (const county of counties) {
      const o = await crawl(county);
      outcomes.push(o);
      if (o === "stopped" || o === "budget") break;
    }
    const stopped = outcomes.includes("stopped");
    result.done =
      !stopped && outcomes.length === counties.length && outcomes.every((o) => o === "complete" || o === "skipped");
    status = stopped ? "stopped" : result.done ? "complete" : "partial";
    return result;
  } catch (err) {
    errorMessage = (err instanceof Error ? err.message : String(err)).slice(0, 500);
    throw err;
  } finally {
    await finalize();
  }
}
