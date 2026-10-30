import { randomBytes } from "node:crypto";
import { Hono } from "hono";
import { z } from "zod";
import type { RestaurantView } from "@askkevin/core";
import {
  addItem,
  createOrGetShare,
  createShortlist,
  deleteShortlist,
  getCandidatesByIds,
  getShortlist,
  getSharedShortlist,
  listShortlists,
  mergeIntoDefault,
  removeItem,
  renameShortlist,
  revokeShare,
  setOrder,
  MAX_ITEMS,
} from "@askkevin/db";
import { requireUser, type AuthEnv } from "../auth";
import { enrich } from "../enrich";
import { makeEnrichDeps, type AppDeps } from "./restaurants";

const nameSchema = z.object({ name: z.string().trim().min(1).max(60) });
const itemSchema = z.object({ establishmentId: z.string() });
const orderSchema = z.object({ establishmentIds: z.array(z.string()).max(MAX_ITEMS) });
const mergeSchema = z.object({ establishmentIds: z.array(z.string()).max(MAX_ITEMS) });
const TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/;

const defaultToken = () => randomBytes(32).toString("base64url");

async function body<T>(req: Request, schema: z.ZodType<T>): Promise<T | null> {
  try {
    const r = schema.safeParse(await req.json());
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

export function shortlistRoutes(deps: AppDeps) {
  const enrichDeps = makeEnrichDeps(deps);
  const token = deps.randomToken ?? defaultToken;
  const auth = requireUser(deps.auth);

  /** Views in list order; establishments that stopped being candidates are dropped. */
  async function views(ids: string[]): Promise<RestaurantView[]> {
    const rows = await getCandidatesByIds(deps.db, ids);
    if (rows.length === 0) return [];
    const enriched = await enrich(rows, enrichDeps());
    const byId = new Map(enriched.map((v) => [v.establishment.id, v]));
    return ids.map((i) => byId.get(i)).filter((v): v is RestaurantView => v !== undefined);
  }

  const notFound = { error: "not_found" as const };
  const invalid = { error: "invalid_body" as const };

  return (
    new Hono<AuthEnv>()
      // Public read-only share view: no auth, never cached, never indexed, no owner data.
      .get("/s/:token", async (c) => {
        c.header("Cache-Control", "no-store");
        c.header("X-Robots-Tag", "noindex");
        const t = c.req.param("token");
        const shared = TOKEN_RE.test(t) ? await getSharedShortlist(deps.db, t) : null;
        if (!shared) return c.json(notFound, 404);
        return c.json({ name: shared.name, items: await views(shared.establishmentIds) });
      })
      .use("/shortlists", auth)
      .use("/shortlists/*", auth)
      .get("/shortlists", async (c) => c.json({ shortlists: await listShortlists(deps.db, c.get("userId")) }))
      .post("/shortlists", async (c) => {
        const b = await body(c.req.raw, nameSchema);
        if (!b) return c.json(invalid, 400);
        const r = await createShortlist(deps.db, c.get("userId"), b.name);
        if (r === "limit_reached") return c.json({ error: "limit_reached" as const }, 409);
        return c.json({ shortlist: r }, 201);
      })
      // Registered before /shortlists/:id so "merge" is not treated as an id.
      .post("/shortlists/merge", async (c) => {
        const b = await body(c.req.raw, mergeSchema);
        if (!b) return c.json(invalid, 400);
        return c.json(await mergeIntoDefault(deps.db, c.get("userId"), b.establishmentIds));
      })
      .get("/shortlists/:id", async (c) => {
        const found = await getShortlist(deps.db, c.get("userId"), c.req.param("id"));
        if (!found) return c.json(notFound, 404);
        return c.json({ shortlist: found.shortlist, items: await views(found.establishmentIds) });
      })
      .patch("/shortlists/:id", async (c) => {
        const b = await body(c.req.raw, nameSchema);
        if (!b) return c.json(invalid, 400);
        const r = await renameShortlist(deps.db, c.get("userId"), c.req.param("id"), b.name);
        return r ? c.json({ shortlist: r }) : c.json(notFound, 404);
      })
      .delete("/shortlists/:id", async (c) => {
        const ok = await deleteShortlist(deps.db, c.get("userId"), c.req.param("id"));
        return ok ? c.body(null, 204) : c.json(notFound, 404);
      })
      .post("/shortlists/:id/items", async (c) => {
        const b = await body(c.req.raw, itemSchema);
        if (!b) return c.json(invalid, 400);
        const userId = c.get("userId");
        const id = c.req.param("id");
        const r = await addItem(deps.db, userId, id, b.establishmentId);
        if (r === null || r === "not_candidate") return c.json(notFound, 404);
        if (r === "full") return c.json({ error: "limit_reached" as const }, 409);
        const found = await getShortlist(deps.db, userId, id);
        if (!found) return c.json(notFound, 404);
        return c.json({ shortlist: found.shortlist, items: await views(found.establishmentIds) });
      })
      .delete("/shortlists/:id/items/:establishmentId", async (c) => {
        const ok = await removeItem(deps.db, c.get("userId"), c.req.param("id"), c.req.param("establishmentId"));
        return ok ? c.body(null, 204) : c.json(notFound, 404);
      })
      .put("/shortlists/:id/order", async (c) => {
        const b = await body(c.req.raw, orderSchema);
        if (!b) return c.json(invalid, 400);
        const userId = c.get("userId");
        const id = c.req.param("id");
        const r = await setOrder(deps.db, userId, id, b.establishmentIds);
        if (r === null) return c.json(notFound, 404);
        if (r === "mismatch") return c.json({ error: "invalid_order" as const }, 400);
        const found = await getShortlist(deps.db, userId, id);
        if (!found) return c.json(notFound, 404);
        return c.json({ shortlist: found.shortlist, items: await views(found.establishmentIds) });
      })
      .post("/shortlists/:id/share", async (c) => {
        const t = await createOrGetShare(deps.db, c.get("userId"), c.req.param("id"), token());
        return t ? c.json({ token: t, url: `/s/${t}` }) : c.json(notFound, 404);
      })
      .delete("/shortlists/:id/share", async (c) => {
        const ok = await revokeShare(deps.db, c.get("userId"), c.req.param("id"));
        return ok ? c.body(null, 204) : c.json(notFound, 404);
      })
  );
}
