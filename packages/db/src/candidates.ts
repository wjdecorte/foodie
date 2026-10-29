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

function encodeCursor(id: string): string {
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

  const rows = pageRows.map((r) => ({
    establishment: {
      id: r.id,
      dphId: r.dphId,
      name: r.name,
      address: r.address,
      city: r.city,
      county: r.county,
      area: r.area as Area | null,
      lat: r.lat as number, // non-null: guaranteed by the isNotNull filters above
      lng: r.lng as number,
      googlePlaceId: r.googlePlaceId,
      yelpId: r.yelpId,
      matchConfidence: r.matchConfidence,
      coordsRefreshedAt: r.coordsRefreshedAt ? r.coordsRefreshedAt.toISOString() : null,
    },
    inspections: byEst.get(r.id) ?? [],
  }));

  return { rows, nextCursor: hasMore ? encodeCursor(pageRows[pageRows.length - 1]!.id) : null };
}
