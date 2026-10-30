import { Hono } from "hono";
import { validator } from "hono/validator";
import { applyFilters, pickRandom, sortRestaurants, type Filters, type RestaurantView } from "@askkevin/core";
import { encodeCursor, getCandidateById, queryCandidates, type Db } from "@askkevin/db";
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

export interface AppDeps {
  db: Db;
  /** null = no Google key: every matched restaurant is "unavailable", with no calls and no budget use. */
  google: RatingProvider | null;
  cache: TtlCache;
  budget: Budget;
  now?: () => Date;
  /** Injectable randomness for /restaurants/pick. */
  rng?: () => number;
  randomUuid?: () => string;
}

const BATCH_FACTOR = 3;
const MAX_LOOPS = 5;
const PICK_WINDOW = 60;
const PICK_MAX_LOOPS = 3;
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

function parsed(raw: QueryInput): ParsedQuery {
  const r = parseQuery(raw);
  if (!r.ok) throw new Error("query validated earlier"); // unreachable: the validator rejects first
  return r.value;
}

export function restaurantRoutes(deps: AppDeps) {
  const now = deps.now ?? (() => new Date());
  const enrichDeps = () => ({
    google: deps.google ?? NO_PROVIDER,
    budget: deps.google ? deps.budget : NO_BUDGET,
    cache: deps.cache,
    now: now(),
  });

  /** SQL candidates (no cursor/limit of its own) -> enrich -> core filters. */
  async function evaluate(filters: Filters, cursor: string | undefined, batch: number) {
    const page = await queryCandidates(deps.db, filters, { ...(cursor ? { cursor } : {}), limit: batch });
    const views = await enrich(page.rows, enrichDeps());
    const { items, skipped } = applyFilters(views, filters);
    return { page, items, skipped };
  }

  async function list(q: ParsedQuery): Promise<ListResponse> {
    const batch = BATCH_FACTOR * q.limit;
    const accepted: RestaurantView[] = [];
    const skipped = new Set<"google">();
    let cursor = q.cursor;
    let nextCursor: string | null = null;

    for (let loop = 0; loop < MAX_LOOPS; loop++) {
      const { page, items, skipped: sk } = await evaluate(q.filters, cursor, batch);
      for (const p of sk) if (p === "google") skipped.add("google");

      const room = q.limit - accepted.length;
      accepted.push(...items.slice(0, room));
      if (accepted.length >= q.limit) {
        // Cursor = last RETURNED item, so rows scanned beyond it are re-evaluated (from cache) next page.
        const more = items.length > room || page.nextCursor !== null;
        nextCursor = more ? encodeCursor(accepted[accepted.length - 1]!.establishment.id) : null;
        break;
      }
      if (page.nextCursor === null) break; // candidates exhausted
      cursor = page.nextCursor;
      // Loop budget spent with fewer than `limit` accepted: everything up to `cursor` was evaluated.
      if (loop === MAX_LOOPS - 1) nextCursor = cursor;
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

  async function pick(q: ParsedQuery): Promise<PickResponse> {
    const randomUuid = deps.randomUuid ?? (() => crypto.randomUUID());
    const pool: RestaurantView[] = [];
    let cursor: string | undefined = encodeCursor(randomUuid());
    let wrapped = false;
    const excluded = new Set(q.exclude);
    for (let loop = 0; loop < PICK_MAX_LOOPS; loop++) {
      const { page, items } = await evaluate(q.filters, cursor, PICK_WINDOW);
      pool.push(...items.filter((i) => !excluded.has(i.establishment.id)));
      if (pool.length > 0) break;
      if (page.nextCursor !== null) {
        cursor = page.nextCursor;
      } else if (!wrapped) {
        wrapped = true;
        cursor = undefined;
      } else break;
    }
    return { item: pickRandom(pool, { ...(deps.rng ? { rng: deps.rng } : {}), exclude: q.exclude }) };
  }

  return new Hono()
    .get("/restaurants", queryValidator, async (c) => c.json(await list(parsed(c.req.valid("query")))))
    // Registered before /:id so "pick" is not treated as an id.
    .get("/restaurants/pick", queryValidator, async (c) => c.json(await pick(parsed(c.req.valid("query")))))
    .get("/restaurants/:id", async (c) => {
      const id = c.req.param("id");
      const row = UUID_RE.test(id) ? await getCandidateById(deps.db, id) : null;
      if (!row) return c.json({ error: "not_found" as const }, 404);
      const [item] = await enrich([row], enrichDeps());
      const body: DetailResponse = { item: item!, inspections: row.inspections, sourceUrl: SOURCE_URL };
      return c.json(body);
    });
}
