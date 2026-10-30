// Candidate query for the picker. SQL applies only the filters the database can
// evaluate (areas, city, near, bounds, cuisines). Price, rating and health filters
// are NOT applied here: they are applied after enrichment in the API layer (core's
// applyFilters), and this query must never exclude a restaurant that it would keep.
// Unmatched restaurants (no google/yelp ids) are still candidates, but rows with NULL
// lat or lng are EXCLUDED: coordinates come from the Google Place match (ingest inserts
// them as NULL), so no coordinates = not yet matched = not shown.
import type { Area, Establishment, Filters, Inspection } from "@askkevin/core";
import { and, asc, desc, eq, gt, inArray, isNotNull, sql, type SQL } from "drizzle-orm";
import type { Db } from "./client.ts";
import { establishment, establishmentCuisine, inspection } from "./schema.ts";

const METERS_PER_MILE = 1609.344;
const MAX_LIMIT = 200;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class InvalidCursorError extends Error {
  constructor(message = "Invalid cursor") {
    super(message);
    this.name = "InvalidCursorError";
  }
}

export interface CandidateRow {
  establishment: Establishment;
  inspections: Inspection[];
}

export interface CandidatePage {
  rows: CandidateRow[];
  nextCursor: string | null;
}

export function encodeCursor(id: string): string {
  return Buffer.from(id, "utf8").toString("base64url");
}

function decodeCursor(cursor: string): string {
  const id = Buffer.from(cursor, "base64url").toString("utf8");
  if (!UUID_RE.test(id) || encodeCursor(id) !== cursor) throw new InvalidCursorError();
  return id.toLowerCase();
}

function clampLimit(limit: number): number {
  if (!Number.isFinite(limit)) return 1;
  return Math.min(MAX_LIMIT, Math.max(1, Math.floor(limit)));
}

type EstRow = typeof establishment.$inferSelect;

async function loadRows(db: Db, pageRows: EstRow[]): Promise<CandidateRow[]> {
  const insp = await db
    .select({
      establishmentId: inspection.establishmentId,
      id: inspection.id,
      inspectedOn: inspection.inspectedOn,
      score: inspection.score,
    })
    .from(inspection)
    .where(
      inArray(
        inspection.establishmentId,
        pageRows.map((r) => r.id),
      ),
    )
    .orderBy(desc(inspection.inspectedOn), desc(inspection.score));

  const byEst = new Map<string, Inspection[]>();
  for (const i of insp) {
    const list = byEst.get(i.establishmentId) ?? [];
    list.push({ id: i.id, inspectedOn: i.inspectedOn, score: i.score });
    byEst.set(i.establishmentId, list);
  }

  return pageRows.map((r) => ({
    establishment: {
      id: r.id,
      dphId: r.dphId,
      name: r.name,
      address: r.address,
      city: r.city,
      county: r.county,
      area: r.area as Area | null,
      lat: r.lat as number, // non-null: callers only pass rows that passed the candidate conditions
      lng: r.lng as number,
      googlePlaceId: r.googlePlaceId,
      yelpId: r.yelpId,
      matchConfidence: r.matchConfidence,
      coordsRefreshedAt: r.coordsRefreshedAt ? r.coordsRefreshedAt.toISOString() : null,
    },
    inspections: byEst.get(r.id) ?? [],
  }));
}

/** One candidate by id with ALL stored inspections (newest first); null if unknown, malformed, or not a candidate. */
export async function getCandidateById(db: Db, id: string): Promise<CandidateRow | null> {
  if (!UUID_RE.test(id)) return null;
  const [row] = await db
    .select()
    .from(establishment)
    .where(
      and(
        eq(establishment.id, id.toLowerCase()),
        isNotNull(establishment.area),
        isNotNull(establishment.lat),
        isNotNull(establishment.lng),
      ),
    )
    .limit(1);
  if (!row) return null;
  return (await loadRows(db, [row]))[0] ?? null;
}

/** Candidates for the given ids, returned in the order of `ids`; unknown, malformed and non-candidate ids are dropped. */
export async function getCandidatesByIds(db: Db, ids: string[]): Promise<CandidateRow[]> {
  const valid = [...new Set(ids.filter((i) => UUID_RE.test(i)).map((i) => i.toLowerCase()))];
  if (valid.length === 0) return [];
  const rows = await db
    .select()
    .from(establishment)
    .where(
      and(
        inArray(establishment.id, valid),
        isNotNull(establishment.area),
        isNotNull(establishment.lat),
        isNotNull(establishment.lng),
      ),
    );
  const loaded = await loadRows(db, rows);
  const byId = new Map(loaded.map((r) => [r.establishment.id, r]));
  return valid.map((id) => byId.get(id)).filter((r): r is CandidateRow => r !== undefined);
}

export async function queryCandidates(
  db: Db,
  f: Filters,
  page: { cursor?: string; limit: number },
): Promise<CandidatePage> {
  const limit = clampLimit(page.limit);
  const conds: (SQL | undefined)[] = [
    isNotNull(establishment.area),
    isNotNull(establishment.lat),
    isNotNull(establishment.lng),
  ];

  if (page.cursor) conds.push(gt(establishment.id, decodeCursor(page.cursor)));
  if (f.areas?.length) conds.push(inArray(establishment.area, f.areas));
  if (f.city) conds.push(sql`lower(${establishment.city}) = lower(${f.city})`);
  if (f.near) {
    const { lat, lng, radiusMi } = f.near;
    conds.push(
      sql`ST_DWithin(${establishment.location}, ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography, ${radiusMi * METERS_PER_MILE})`,
    );
  }
  if (f.bounds) {
    const { n, s, e, w } = f.bounds;
    conds.push(
      sql`${establishment.lat} BETWEEN ${s} AND ${n}`,
      sql`${establishment.lng} BETWEEN ${w} AND ${e}`,
    );
  }
  if (f.cuisines?.length) {
    const slugs = f.cuisines.map((c) => c.toLowerCase());
    conds.push(
      sql`EXISTS (SELECT 1 FROM ${establishmentCuisine} WHERE ${eq(establishmentCuisine.establishmentId, establishment.id)} AND lower(${establishmentCuisine.cuisineSlug}) IN (${sql.join(
        slugs.map((s) => sql`${s}`),
        sql`, `,
      )}))`,
    );
  }

  const found = await db
    .select()
    .from(establishment)
    .where(and(...conds))
    .orderBy(asc(establishment.id))
    .limit(limit + 1);

  const hasMore = found.length > limit;
  const pageRows = hasMore ? found.slice(0, limit) : found;
  if (pageRows.length === 0) return { rows: [], nextCursor: null };

  const rows = await loadRows(db, pageRows);

  return { rows, nextCursor: hasMore ? encodeCursor(pageRows[pageRows.length - 1]!.id) : null };
}
