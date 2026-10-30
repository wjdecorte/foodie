import { Hono } from "hono";
import { validator } from "hono/validator";
import { applyFilters, sortRestaurants, summarizeHealth, type Filters, type RestaurantView } from "@askkevin/core";
import { encodeCursor, getCandidateById, getCandidatesByIds, queryCandidates, type CandidateRow, type Db } from "@askkevin/db";
import type { RatingProvider } from "@askkevin/providers";
import type { Budget } from "../budget";
import type { TtlCache } from "../cache";
import { enrich } from "../enrich";
import {
  parseQuery,
  querySchema,
  SOURCE_URL,
  type DetailResponse,
  type ListResponse,
  type ParsedQuery,
  type PickResponse,
} from "../schemas";

/** Resolves the signed-in user for a request; null = signed out. Task 20 supplies the Clerk implementation. */
export type Authenticator = (req: Request) => Promise<{ userId: string } | null>;

export interface AppDeps {
  /** Absent = every /shortlists route answers 401. */
  auth?: Authenticator;
  /** Share-token generator; default 32 random bytes, base64url. */
  randomToken?: () => string;
  db: Db;
  /** null = no Google key: every matched restaurant is "unavailable", with no calls and no budget use. */
  google: RatingProvider | null;
  cache: TtlCache;
  budget: Budget;
  now?: () => Date;
  /** Injectable randomness for /restaurants/pick. */
  rng?: () => number;
  randomUuid?: () => string;
  /** Max candidates /restaurants/pick scans per request; default 600. */
  pickScanCap?: number;
  /** Max SQL batches per list request; default 8. */
  listMaxLoops?: number;
}

const MIN_BATCH = 10;
const DEFAULT_MAX_LOOPS = 8;
const PICK_SCAN_CAP = 600;
const PICK_PAGE = 200;
const PICK_GROUP = 5;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Provider used when there is no Google key; never reached because the budget below always refuses. */
const NO_PROVIDER: RatingProvider = {
  fetchMany: () => Promise.reject(new Error("google is not configured")),
};
const NO_BUDGET: Budget = { tryConsume: () => false, remaining: () => 0 };

type QueryInput = Partial<Record<keyof typeof querySchema.shape, string>>;

const queryValidator = validator("query", (value, c) => {
  const r = parseQuery(value as Record<string, string>);
  if (!r.ok) return c.json({ error: "invalid_query" as const, issues: r.issues }, 400);
  // Client-facing input type stays the raw query strings (what `hc` sends); handlers re-parse.
  return value as QueryInput;
});

const BY_IDS_MAX = 50;

/** `ids` is required (it may be empty), at most 50 comma-separated uuids. */
const byIdsValidator = validator("query", (value, c) => {
  const raw = (value as Record<string, unknown>)["ids"];
  const ids = typeof raw === "string" ? (raw === "" ? [] : raw.split(",")) : null;
  if (ids === null || ids.length > BY_IDS_MAX || !ids.every((i) => UUID_RE.test(i))) {
    return c.json({ error: "invalid_query" as const }, 400);
  }
  return { ids: ids.map((i) => i.toLowerCase()) };
});

function parsed(raw: QueryInput): ParsedQuery {
  const r = parseQuery(raw);
  if (!r.ok) throw new Error("query validated earlier"); // unreachable: the validator rejects first
  return r.value;
}

/** Filters split by where they are evaluated. SQL keys are NEVER re-applied by core. */
function splitFilters(f: Filters): { health: Filters; post: Filters; hasPost: boolean } {
  const health: Filters = {};
  if (f.minHealth !== undefined) health.minHealth = f.minHealth;
  if (f.minGrade !== undefined) health.minGrade = f.minGrade;
  if (f.includeNoInspection !== undefined) health.includeNoInspection = f.includeNoInspection;
  const post: Filters = {};
  if (f.priceMin !== undefined) post.priceMin = f.priceMin;
  if (f.priceMax !== undefined) post.priceMax = f.priceMax;
  if (f.includeUnknownPrice !== undefined) post.includeUnknownPrice = f.includeUnknownPrice;
  if (f.minGoogle !== undefined) post.minGoogle = f.minGoogle;
  if (f.minReviews !== undefined) post.minReviews = f.minReviews;
  return { health, post, hasPost: f.priceMin !== undefined || f.priceMax !== undefined || f.minGoogle !== undefined || f.minReviews !== undefined };
}

/** Enrichment dependencies shared by every route that builds RestaurantViews. */
export function makeEnrichDeps(deps: AppDeps) {
  const now = deps.now ?? (() => new Date());
  return () => ({
    google: deps.google ?? NO_PROVIDER,
    budget: deps.google ? deps.budget : NO_BUDGET,
    cache: deps.cache,
    now: now(),
  });
}

export function restaurantRoutes(deps: AppDeps) {
  const now = deps.now ?? (() => new Date());
  const enrichDeps = makeEnrichDeps(deps);

  /** Health-only pre-pass on unenriched rows (needs no Google data). */
  function healthSurvivors(rows: CandidateRow[], health: Filters): CandidateRow[] {
    const at = now();
    const views: RestaurantView[] = rows.map((r) => ({
      establishment: r.establishment,
      health: summarizeHealth(r.inspections, at),
      google: null,
      yelp: null,
    }));
    const ok = new Set(applyFilters(views, health).items.map((v) => v.establishment.id));
    return rows.filter((r) => ok.has(r.establishment.id));
  }

  async function list(q: ParsedQuery): Promise<ListResponse> {
    const { health, post, hasPost } = splitFilters(q.filters);
    const maxLoops = deps.listMaxLoops ?? DEFAULT_MAX_LOOPS;
    const batch = Math.max(MIN_BATCH, q.limit);
    const accepted: RestaurantView[] = [];
    const skipped = new Set<"google">();
    let cursor = q.cursor;
    let nextCursor: string | null = null;

    for (let loop = 0; loop < maxLoops; loop++) {
      const page = await queryCandidates(deps.db, q.filters, { ...(cursor ? { cursor } : {}), limit: batch });
      const room = q.limit - accepted.length;
      const survivors = healthSurvivors(page.rows, health);
      // Without post-enrichment filters every survivor is accepted, so enrich only what is needed.
      const toEnrich = hasPost ? survivors : survivors.slice(0, room);
      const trimmed = survivors.length - toEnrich.length;
      const enriched = toEnrich.length > 0 ? await enrich(toEnrich, enrichDeps()) : [];
      // Only post-enrichment keys reach core: SQL-evaluated keys (areas, city, near, bounds, cuisines) are never re-applied.
      const { items, skipped: sk } = applyFilters(enriched, post);
      for (const p of sk) if (p === "google") skipped.add("google");

      accepted.push(...items.slice(0, room));
      if (accepted.length >= q.limit) {
        // Cursor = last RETURNED item, so rows scanned beyond it are re-evaluated (from cache) next page.
        const more = items.length > room || trimmed > 0 || page.nextCursor !== null;
        nextCursor = more ? encodeCursor(accepted[accepted.length - 1]!.establishment.id) : null;
        break;
      }
      if (page.nextCursor === null) break; // candidates exhausted
      cursor = page.nextCursor;
      // Loop budget spent with fewer than `limit` accepted: everything up to `cursor` was evaluated.
      if (loop === maxLoops - 1) nextCursor = cursor;
    }

    const origin = q.filters.near ? { lat: q.filters.near.lat, lng: q.filters.near.lng } : undefined;
    return {
      // Sort is page-local: it reorders only the items returned in this response.
      items: sortRestaurants(accepted, q.sort, origin),
      nextCursor,
      ratingFilterSkipped: [...skipped],
      mayHaveMore: nextCursor !== null,
    };
  }

  /** Fisher-Yates with the injected rng (rng() = 0 keeps order, rng() ~ 1 brings the last item first). */
  function shuffle<T>(arr: T[]): T[] {
    const rng = deps.rng ?? Math.random;
    const a = [...arr];
    for (let i = 0; i < a.length - 1; i++) {
      const j = Math.min(a.length - 1, i + Math.floor(rng() * (a.length - i)));
      [a[i], a[j]] = [a[j]!, a[i]!];
    }
    return a;
  }

  async function pick(q: ParsedQuery): Promise<PickResponse> {
    const { health, post, hasPost } = splitFilters(q.filters);
    const cap = deps.pickScanCap ?? PICK_SCAN_CAP;
    const excluded = new Set(q.exclude);
    const startId = (deps.randomUuid ?? (() => crypto.randomUUID()))().toLowerCase();
    let cursor: string | undefined = encodeCursor(startId);
    let wrapped = false;
    let scanned = 0;

    while (scanned < cap) {
      const page = await queryCandidates(deps.db, q.filters, {
        ...(cursor ? { cursor } : {}),
        limit: Math.min(PICK_PAGE, cap - scanned),
      });
      // After wrapping, only rows up to the random start are new; reaching past it completes the lap.
      const lapDone = wrapped && page.rows.some((r) => r.establishment.id > startId);
      const rows = wrapped ? page.rows.filter((r) => r.establishment.id <= startId) : page.rows;
      scanned += rows.length;

      const pool = shuffle(healthSurvivors(rows, health).filter((r) => !excluded.has(r.establishment.id)));
      // No post-enrichment filter: the first shuffled item is the answer, so enrich only it.
      for (let i = 0; i < pool.length; i += hasPost ? PICK_GROUP : 1) {
        const group = pool.slice(i, i + (hasPost ? PICK_GROUP : 1));
        const { items } = applyFilters(await enrich(group, enrichDeps()), post);
        if (items[0]) return { item: items[0], searchedAll: false };
      }

      if (lapDone) return { item: null, searchedAll: true };
      if (page.nextCursor !== null) {
        cursor = page.nextCursor;
      } else if (!wrapped) {
        wrapped = true;
        cursor = undefined;
      } else {
        return { item: null, searchedAll: true };
      }
    }
    return { item: null, searchedAll: false };
  }

  return new Hono()
    .get("/restaurants", queryValidator, async (c) => c.json(await list(parsed(c.req.valid("query")))))
    // Registered before /:id so "pick" is not treated as an id.
    .get("/restaurants/pick", queryValidator, async (c) => c.json(await pick(parsed(c.req.valid("query")))))
    // Registered before /:id so "by-ids" is not treated as an id.
    .get("/restaurants/by-ids", byIdsValidator, async (c) => {
      const rows = await getCandidatesByIds(deps.db, c.req.valid("query").ids);
      const items = rows.length > 0 ? await enrich(rows, enrichDeps()) : [];
      return c.json({ items });
    })
    .get("/restaurants/:id", async (c) => {
      const id = c.req.param("id");
      const row = UUID_RE.test(id) ? await getCandidateById(deps.db, id) : null;
      if (!row) return c.json({ error: "not_found" as const }, 404);
      const [item] = await enrich([row], enrichDeps());
      const body: DetailResponse = { item: item!, inspections: row.inspections, sourceUrl: SOURCE_URL };
      return c.json(body);
    });
}
