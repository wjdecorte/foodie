import { z } from "zod";
import type { Filters, Inspection, RestaurantView, SortKey } from "@askkevin/core";

export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 50;
export const SOURCE_URL = "https://ga.healthinspections.us/stateofgeorgia/";

/*
 * Query-string contract for GET /restaurants and GET /restaurants/pick.
 *
 *   areas                 comma list of cherokee|forsyth|cobb|north-fulton|dunwoody
 *   city                  exact city name (case-insensitive)
 *   near                  "lat,lng,radiusMi"
 *   bounds                "n,s,e,w"
 *   cuisines              comma list of cuisine slugs (OR)
 *   priceMin / priceMax   1-4
 *   includeUnknownPrice   true|false
 *   minGoogle             0-5
 *   minReviews            integer >= 0
 *   minHealth             0-100
 *   minGrade              A|B|C|F
 *   includeNoInspection   true|false
 *   sort                  best|health|rating|distance|price (default best; page-local)
 *   cursor                opaque, from a previous nextCursor
 *   limit                 default 20, clamped to 1..50 (non-numeric is a 400)
 *   exclude               (pick only) comma list of establishment ids (lowercased)
 *
 * Enum and boolean values are case-insensitive.
 *
 * Unknown params (including minYelp) are ignored. An empty string means "absent".
 * Invalid values produce a 400 {error:"invalid_query", issues:[{path,message}]}.
 */

const NUM_RE = /^[+-]?(\d+\.?\d*|\.\d+)$/;

/** Empty string -> undefined, so `?areas=` behaves like the param being absent. */
const opt = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === "" ? undefined : v), schema.optional());

const num = z
  .string()
  .regex(NUM_RE, "must be a number")
  .transform(Number);
const int = z
  .string()
  .regex(/^[+-]?\d+$/, "must be an integer")
  .transform(Number);
/** Case-insensitive helpers: enums and booleans accept any casing. */
const lower = (v: unknown) => (typeof v === "string" ? v.toLowerCase() : v);
const upper = (v: unknown) => (typeof v === "string" ? v.toUpperCase() : v);
const bool = z.preprocess(lower, z.enum(["true", "false"])).transform((v) => v === "true");

/** "a,b,c" -> parts (trimmed, empties dropped). */
const parts = (s: string): string[] =>
  s
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
const list = z.string().transform(parts);
const lowerList = z.string().transform((s) => parts(s).map((p) => p.toLowerCase()));

const AREA = z.enum(["cherokee", "forsyth", "cobb", "north-fulton", "dunwoody"]);
const tier = int.pipe(z.number().int().min(1).max(4)).transform((n) => n as 1 | 2 | 3 | 4);

const nearSchema = z
  .string()
  .transform(parts)
  .pipe(z.tuple([num, num, num]))
  .pipe(
    z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180), z.number().positive().max(500)]),
  )
  .transform(([lat, lng, radiusMi]) => ({ lat, lng, radiusMi }));

const boundsSchema = z
  .string()
  .transform(parts)
  .pipe(z.tuple([num, num, num, num]))
  .pipe(
    z
      .tuple([
        z.number().min(-90).max(90),
        z.number().min(-90).max(90),
        z.number().min(-180).max(180),
        z.number().min(-180).max(180),
      ])
      .refine(([n, s]) => n >= s, "n must be >= s"),
  )
  .transform(([n, s, e, w]) => ({ n, s, e, w }));

export const querySchema = z.object({
  areas: opt(lowerList.pipe(z.array(AREA))),
  city: opt(z.string().trim()),
  near: opt(nearSchema),
  bounds: opt(boundsSchema),
  cuisines: opt(list),
  priceMin: opt(tier),
  priceMax: opt(tier),
  includeUnknownPrice: opt(bool),
  minGoogle: opt(num.pipe(z.number().min(0).max(5))),
  minReviews: opt(int.pipe(z.number().int().min(0))),
  minHealth: opt(num.pipe(z.number().min(0).max(100))),
  minGrade: opt(z.preprocess(upper, z.enum(["A", "B", "C", "F"]))),
  includeNoInspection: opt(bool),
  sort: opt(z.preprocess(lower, z.enum(["best", "health", "rating", "distance", "price"]))),
  cursor: opt(z.string()),
  limit: opt(int),
  exclude: opt(lowerList),
});

export interface ParsedQuery {
  filters: Filters;
  sort: SortKey;
  cursor: string | undefined;
  limit: number;
  exclude: string[];
}

export interface QueryIssue {
  path: string;
  message: string;
}

export type ParseResult = { ok: true; value: ParsedQuery } | { ok: false; issues: QueryIssue[] };

export function parseQuery(raw: Record<string, string | undefined>): ParseResult {
  const r = querySchema.safeParse(raw);
  if (!r.success) {
    return {
      ok: false,
      issues: r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    };
  }
  const q = r.data;
  const filters: Filters = {};
  if (q.areas?.length) filters.areas = q.areas;
  if (q.city) filters.city = q.city;
  if (q.near) filters.near = q.near;
  if (q.bounds) filters.bounds = q.bounds;
  if (q.cuisines?.length) filters.cuisines = q.cuisines;
  if (q.priceMin !== undefined) filters.priceMin = q.priceMin;
  if (q.priceMax !== undefined) filters.priceMax = q.priceMax;
  if (q.includeUnknownPrice !== undefined) filters.includeUnknownPrice = q.includeUnknownPrice;
  if (q.minGoogle !== undefined) filters.minGoogle = q.minGoogle;
  if (q.minReviews !== undefined) filters.minReviews = q.minReviews;
  if (q.minHealth !== undefined) filters.minHealth = q.minHealth;
  if (q.minGrade) filters.minGrade = q.minGrade;
  if (q.includeNoInspection !== undefined) filters.includeNoInspection = q.includeNoInspection;
  return {
    ok: true,
    value: {
      filters,
      sort: q.sort ?? "best",
      cursor: q.cursor,
      limit: Math.min(MAX_LIMIT, Math.max(1, q.limit ?? DEFAULT_LIMIT)),
      exclude: q.exclude ?? [],
    },
  };
}

export interface ListResponse {
  items: RestaurantView[];
  nextCursor: string | null;
  ratingFilterSkipped: "google"[];
  mayHaveMore: boolean;
}
export interface PickResponse {
  item: RestaurantView | null;
  /** true: every candidate was evaluated, so no match exists. false: the scan cap stopped the search. */
  searchedAll: boolean;
}
export interface DetailResponse {
  item: RestaurantView;
  inspections: Inspection[];
  sourceUrl: string;
}
export interface ErrorResponse {
  error: "invalid_query" | "invalid_cursor" | "not_found" | "internal";
}
