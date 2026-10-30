import { afterAll, beforeAll, describe, expect, expectTypeOf, it } from "vitest";
import { hc } from "hono/client";
import { schema, type Db } from "@askkevin/db";
import { eq } from "drizzle-orm";
import { ProviderRequestError, type RatingProvider } from "@askkevin/providers";
import type { RatingInfo, RestaurantView } from "@askkevin/core";
import { createTestDb } from "@askkevin/db/testing";
import { createApp, type AppType, type Authenticator } from "../app";
import { createMemoryBudget } from "../budget";
import { createMemoryCache } from "../cache";

let db: Db;
let close: () => Promise<void>;
const est: string[] = [];
let nonCandidate = "";
const NOW = new Date("2026-10-29T12:00:00Z");
const MISSING = "00000000-0000-4000-8000-000000000000";

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  for (let i = 0; i < 5; i++) {
    const [r] = await db
      .insert(schema.establishment)
      .values({
        dphId: `e${i}`, name: `e${i}`, address: "x", city: "Cumming", county: "Forsyth", area: "forsyth",
        lat: 34.2 + i / 100, lng: -84.1, googlePlaceId: `g-${i}`,
      })
      .returning({ id: schema.establishment.id });
    est.push(r!.id);
  }
  const [n] = await db
    .insert(schema.establishment)
    .values({ dphId: "nc", name: "nc", address: "x", city: "Atlanta", county: "Fulton", area: null })
    .returning({ id: schema.establishment.id });
  nonCandidate = n!.id;
});
afterAll(async () => {
  await close?.();
});

function provider(mode: "ok" | "down" = "ok"): RatingProvider {
  return {
    async fetchMany(ids) {
      if (mode === "down") throw new ProviderRequestError("down", 503);
      const out = new Map<string, RatingInfo>();
      for (const id of ids) {
        out.set(id, { provider: "google", rating: 4.2, reviewCount: 50, priceTier: 2, cuisines: ["thai"], url: "https://maps.example/x", status: "ok" });
      }
      return out;
    },
  };
}

const asUser = (userId: string): Authenticator => async () => ({ userId });
// Reads the user from a header so one app serves several users.
const byHeader: Authenticator = async (req) => {
  const u = req.headers.get("x-user");
  return u ? { userId: u } : null;
};

function setup(opts: { auth?: Authenticator | undefined; mode?: "ok" | "down"; randomToken?: () => string } = {}) {
  return createApp({
    db,
    google: provider(opts.mode),
    cache: createMemoryCache(),
    budget: createMemoryBudget({ daily: { google: 100000 } }),
    now: () => NOW,
    ...("auth" in opts ? (opts.auth ? { auth: opts.auth } : {}) : { auth: byHeader }),
    ...(opts.randomToken ? { randomToken: opts.randomToken } : {}),
  });
}
type App = ReturnType<typeof setup>;

function call(app: App, user: string | null, method: string, path: string, body?: unknown) {
  return app.request(path, {
    method,
    headers: { ...(user ? { "x-user": user } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
const json = async (r: Response) => (await r.json()) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
let userSeq = 0;
const newUser = () => `user-${++userSeq}`;
async function mk(app: App, user: string, name = "L") {
  const r = await call(app, user, "POST", "/shortlists", { name });
  expect(r.status).toBe(201);
  return (await json(r)).shortlist.id as string;
}

describe("authentication", () => {
  const routes: [string, string, unknown?][] = [
    ["GET", "/shortlists"],
    ["POST", "/shortlists", { name: "x" }],
    ["POST", "/shortlists/merge", { establishmentIds: [] }],
    ["GET", `/shortlists/${MISSING}`],
    ["PATCH", `/shortlists/${MISSING}`, { name: "x" }],
    ["DELETE", `/shortlists/${MISSING}`],
    ["POST", `/shortlists/${MISSING}/items`, { establishmentId: MISSING }],
    ["DELETE", `/shortlists/${MISSING}/items/${MISSING}`],
    ["PUT", `/shortlists/${MISSING}/order`, { establishmentIds: [] }],
    ["POST", `/shortlists/${MISSING}/share`],
    ["DELETE", `/shortlists/${MISSING}/share`],
  ];
  const variants: [string, App][] = [
    ["no authenticator", setup({ auth: undefined })],
    ["authenticator returns null", setup({ auth: async () => null })],
    ["authenticator throws", setup({ auth: async () => { throw new Error("secret postgres://u:p@h/db"); } })],
  ];
  for (const [label, app] of variants) {
    it.each(routes)(`${label}: %s %s -> 401`, async (method, path, body) => {
      const r = await call(app, "someone", method, path, body);
      expect(r.status).toBe(401);
      const text = await r.text();
      expect(JSON.parse(text)).toEqual({ error: "unauthorized" });
      expect(text).not.toContain("secret");
    });
  }
  it("GET /s/:token needs no authenticator", async () => {
    const owner = setup();
    const a = newUser();
    const id = await mk(owner, a);
    const { token } = await json(await call(owner, a, "POST", `/shortlists/${id}/share`));
    const anon = setup({ auth: undefined });
    expect((await anon.request(`/s/${token}`)).status).toBe(200);
  });
});

describe("shortlist CRUD and validation", () => {
  it("creates, lists newest first with counts, renames, deletes", async () => {
    const app = setup();
    const u = newUser();
    const a = await mk(app, u, "  First  ");
    const b = await mk(app, u, "Second");
    await call(app, u, "POST", `/shortlists/${a}/items`, { establishmentId: est[0] });
    const list = await json(await call(app, u, "GET", "/shortlists"));
    expect(list.shortlists.map((s: any) => [s.name, s.itemCount, s.shared])).toEqual([["Second", 0, false], ["First", 1, false]]); // eslint-disable-line @typescript-eslint/no-explicit-any
    const ren = await call(app, u, "PATCH", `/shortlists/${b}`, { name: "Renamed" });
    expect((await json(ren)).shortlist.name).toBe("Renamed");
    expect((await call(app, u, "DELETE", `/shortlists/${b}`)).status).toBe(204);
    expect((await call(app, u, "GET", `/shortlists/${b}`)).status).toBe(404);
  });

  it("validates names and bodies", async () => {
    const app = setup();
    const u = newUser();
    for (const name of ["", "   ", "x".repeat(61), 5, null]) {
      expect((await call(app, u, "POST", "/shortlists", { name })).status).toBe(400);
    }
    expect((await call(app, u, "POST", "/shortlists", { name: "x".repeat(60) })).status).toBe(201);
    const bad = await app.request("/shortlists", { method: "POST", headers: { "x-user": u }, body: "{not json" });
    expect(bad.status).toBe(400);
    const id = await mk(app, u);
    expect((await call(app, u, "PATCH", `/shortlists/${id}`, { name: "" })).status).toBe(400);
  });

  it("malformed ids are 404, never 500", async () => {
    const app = setup();
    const u = newUser();
    for (const [m, p, b] of [
      ["GET", "/shortlists/nope"], ["PATCH", "/shortlists/nope", { name: "x" }], ["DELETE", "/shortlists/nope"],
      ["POST", "/shortlists/nope/items", { establishmentId: MISSING }], ["DELETE", "/shortlists/nope/items/nope"],
      ["PUT", "/shortlists/nope/order", { establishmentIds: [] }], ["POST", "/shortlists/nope/share"], ["DELETE", "/shortlists/nope/share"],
    ] as const) {
      expect((await call(app, u, m, p, b)).status, `${m} ${p}`).toBe(404);
    }
  });

  it("limits to 20 shortlists", async () => {
    const app = setup();
    const u = newUser();
    for (let i = 0; i < 20; i++) await mk(app, u, `l${i}`);
    const r = await call(app, u, "POST", "/shortlists", { name: "21st" });
    expect(r.status).toBe(409);
    expect(await json(r)).toEqual({ error: "limit_reached" });
  });
});

describe("items and ordering", () => {
  it("adds idempotently in order, enriches, rejects non-candidates", async () => {
    const app = setup();
    const u = newUser();
    const id = await mk(app, u);
    expect((await call(app, u, "POST", `/shortlists/${id}/items`, { establishmentId: est[1] })).status).toBe(200);
    await call(app, u, "POST", `/shortlists/${id}/items`, { establishmentId: est[0] });
    const again = await call(app, u, "POST", `/shortlists/${id}/items`, { establishmentId: est[1] });
    expect(again.status).toBe(200);
    const body = await json(again);
    expect(body.items.map((v: RestaurantView) => v.establishment.id)).toEqual([est[1], est[0]]);
    expect(body.items[0].google.rating).toBe(4.2);
    expect(body.shortlist.itemCount).toBe(2);
    for (const bad of [nonCandidate, MISSING, "junk"]) {
      const r = await call(app, u, "POST", `/shortlists/${id}/items`, { establishmentId: bad });
      expect(r.status).toBe(404);
      expect(await json(r)).toEqual({ error: "not_found" });
    }
    expect((await call(app, u, "POST", `/shortlists/${id}/items`, {})).status).toBe(400);
    const rows = await db.select().from(schema.shortlistItem).where(eq(schema.shortlistItem.shortlistId, id));
    expect(rows).toHaveLength(2);
  });

  it("removes idempotently", async () => {
    const app = setup();
    const u = newUser();
    const id = await mk(app, u);
    await call(app, u, "POST", `/shortlists/${id}/items`, { establishmentId: est[0] });
    expect((await call(app, u, "DELETE", `/shortlists/${id}/items/${est[0]}`)).status).toBe(204);
    expect((await call(app, u, "DELETE", `/shortlists/${id}/items/${est[0]}`)).status).toBe(204);
    expect((await json(await call(app, u, "GET", `/shortlists/${id}`))).items).toEqual([]);
  });

  it("reorders only by permutation", async () => {
    const app = setup();
    const u = newUser();
    const id = await mk(app, u);
    for (const e of est.slice(0, 3)) await call(app, u, "POST", `/shortlists/${id}/items`, { establishmentId: e });
    const order = [est[2]!, est[0]!, est[1]!];
    const ok = await call(app, u, "PUT", `/shortlists/${id}/order`, { establishmentIds: order });
    expect(ok.status).toBe(200);
    const get = await json(await call(app, u, "GET", `/shortlists/${id}`));
    expect(get.items.map((v: RestaurantView) => v.establishment.id)).toEqual(order);
    for (const ids of [[est[2]!, est[0]!], [est[2]!, est[2]!, est[0]!], [...order, est[3]!], [est[2]!, est[0]!, est[3]!]]) {
      expect((await call(app, u, "PUT", `/shortlists/${id}/order`, { establishmentIds: ids })).status).toBe(400);
    }
    const after = await json(await call(app, u, "GET", `/shortlists/${id}`));
    expect(after.items.map((v: RestaurantView) => v.establishment.id)).toEqual(order);
  });

  it("limits to 200 items", async () => {
    const app = setup();
    const u = newUser();
    const id = await mk(app, u);
    const made = await db
      .insert(schema.establishment)
      .values(Array.from({ length: 200 }, (_, i) => ({
        dphId: `cap${userSeq}-${i}`, name: "c", address: "x", city: "Cumming", county: "Forsyth", area: "forsyth" as const, lat: 34.2, lng: -84.1,
      })))
      .returning({ id: schema.establishment.id });
    const m = await call(app, u, "POST", "/shortlists/merge", { establishmentIds: made.map((r) => r.id) });
    expect((await json(m)).added).toBe(200);
    const [{ id: listId }] = (await json(await call(app, u, "GET", "/shortlists"))).shortlists as { id: string }[] as [{ id: string }];
    const r = await call(app, u, "POST", `/shortlists/${listId}/items`, { establishmentId: est[0] });
    expect(r.status).toBe(409);
    expect(await json(r)).toEqual({ error: "limit_reached" });
    expect(id).toBeTruthy();
  });

  it("survives provider failure with unavailable ratings", async () => {
    const app = setup({ mode: "down" });
    const u = newUser();
    const id = await mk(app, u);
    await call(app, u, "POST", `/shortlists/${id}/items`, { establishmentId: est[0] });
    const r = await call(app, u, "GET", `/shortlists/${id}`);
    expect(r.status).toBe(200);
    const body = await json(r);
    expect(body.items).toHaveLength(1);
    expect(body.items[0].google?.rating ?? null).toBeNull();
  });
});

describe("owner isolation", () => {
  it("another user gets 404 everywhere and nothing changes", async () => {
    const app = setup();
    const a = newUser();
    const b = newUser();
    const id = await mk(app, a, "Mine");
    await call(app, a, "POST", `/shortlists/${id}/items`, { establishmentId: est[0] });
    await call(app, a, "POST", `/shortlists/${id}/items`, { establishmentId: est[1] });
    const { token } = await json(await call(app, a, "POST", `/shortlists/${id}/share`));
    const attempts: [string, string, unknown?][] = [
      ["GET", `/shortlists/${id}`],
      ["PATCH", `/shortlists/${id}`, { name: "Hacked" }],
      ["DELETE", `/shortlists/${id}`],
      ["POST", `/shortlists/${id}/items`, { establishmentId: est[2] }],
      ["DELETE", `/shortlists/${id}/items/${est[0]}`],
      ["PUT", `/shortlists/${id}/order`, { establishmentIds: [est[1], est[0]] }],
      ["POST", `/shortlists/${id}/share`],
      ["DELETE", `/shortlists/${id}/share`],
    ];
    for (const [m, p, body] of attempts) {
      const r = await call(app, b, m, p, body);
      expect(r.status, `${m} ${p}`).toBe(404);
      expect(await json(r)).toEqual({ error: "not_found" });
    }
    expect((await json(await call(app, b, "GET", "/shortlists"))).shortlists).toEqual([]);
    const mine = await json(await call(app, a, "GET", `/shortlists/${id}`));
    expect(mine.shortlist.name).toBe("Mine");
    expect(mine.items.map((v: RestaurantView) => v.establishment.id)).toEqual([est[0], est[1]]);
    expect((await app.request(`/s/${token}`)).status).toBe(200); // share untouched
  });
});

describe("merge", () => {
  it("creates the default list, is idempotent, ignores bad ids", async () => {
    const app = setup();
    const u = newUser();
    const ids = [est[0], est[1], est[1], nonCandidate, MISSING, "junk"];
    const first = await json(await call(app, u, "POST", "/shortlists/merge", { establishmentIds: ids }));
    expect(first).toMatchObject({ added: 2, ignored: 3 });
    const second = await json(await call(app, u, "POST", "/shortlists/merge", { establishmentIds: ids }));
    expect(second).toMatchObject({ shortlistId: first.shortlistId, added: 0, ignored: 3 });
    const lists = (await json(await call(app, u, "GET", "/shortlists"))).shortlists;
    expect(lists).toHaveLength(1);
    expect(lists[0]).toMatchObject({ name: "My shortlist", itemCount: 2 });
  });

  it("uses the oldest list when several exist", async () => {
    const app = setup();
    const u = newUser();
    const oldest = await mk(app, u, "old");
    await mk(app, u, "newer");
    const r = await json(await call(app, u, "POST", "/shortlists/merge", { establishmentIds: [est[0]] }));
    expect(r.shortlistId).toBe(oldest);
  });

  it("concurrent merges leave no duplicates", async () => {
    const app = setup();
    const u = newUser();
    await Promise.all([1, 2, 3].map(() => call(app, u, "POST", "/shortlists/merge", { establishmentIds: est })));
    const lists = (await json(await call(app, u, "GET", "/shortlists"))).shortlists;
    expect(lists).toHaveLength(1);
    expect(lists[0].itemCount).toBe(est.length);
  });

  it("validates the body (max 200)", async () => {
    const app = setup();
    const u = newUser();
    expect((await call(app, u, "POST", "/shortlists/merge", { establishmentIds: Array(201).fill(est[0]) })).status).toBe(400);
    expect((await call(app, u, "POST", "/shortlists/merge", {})).status).toBe(400);
  });
});

describe("sharing", () => {
  it("returns an unguessable idempotent token and a public enriched view", async () => {
    const app = setup();
    const u = newUser();
    const id = await mk(app, u, "Dinner");
    await call(app, u, "POST", `/shortlists/${id}/items`, { establishmentId: est[0] });
    const s1 = await json(await call(app, u, "POST", `/shortlists/${id}/share`));
    const s2 = await json(await call(app, u, "POST", `/shortlists/${id}/share`));
    expect(s1.token).toBe(s2.token);
    expect(s1.token).toMatch(/^[A-Za-z0-9_-]{43,}$/);
    expect(s1.url).toBe(`/s/${s1.token}`);
    expect(s1.token).not.toContain(u);
    expect((await json(await call(app, u, "GET", "/shortlists"))).shortlists[0].shared).toBe(true);

    const res = await app.request(`/s/${s1.token}`); // no user header
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex");
    const text = await res.text();
    expect(text).not.toContain(u);
    expect(text).not.toContain("userId");
    const body = JSON.parse(text);
    expect(body.name).toBe("Dinner");
    expect(body.items[0].google.rating).toBe(4.2);
    expect(Object.keys(body).sort()).toEqual(["items", "name"]);
  });

  it("tokens differ across lists", async () => {
    const app = setup();
    const u = newUser();
    const a = await json(await call(app, u, "POST", `/shortlists/${await mk(app, u)}/share`));
    const b = await json(await call(app, u, "POST", `/shortlists/${await mk(app, u)}/share`));
    expect(a.token).not.toBe(b.token);
  });

  it("revoke kills the token; re-share rotates and the old token stays dead", async () => {
    const seq = [`tok-${"a".repeat(40)}`, `tok-${"b".repeat(40)}`];
    let n = 0;
    const app = setup({ randomToken: () => seq[n++ % 2]! });
    const u = newUser();
    const id = await mk(app, u);
    const first = (await json(await call(app, u, "POST", `/shortlists/${id}/share`))).token;
    expect((await call(app, u, "DELETE", `/shortlists/${id}/share`)).status).toBe(204);
    expect((await call(app, u, "DELETE", `/shortlists/${id}/share`)).status).toBe(204);
    const dead = await app.request(`/s/${first}`);
    expect(dead.status).toBe(404);
    expect(dead.headers.get("cache-control")).toBe("no-store");
    expect((await json(await call(app, u, "GET", "/shortlists"))).shortlists[0].shared).toBe(false);
    const second = (await json(await call(app, u, "POST", `/shortlists/${id}/share`))).token;
    expect(second).not.toBe(first);
    expect((await app.request(`/s/${second}`)).status).toBe(200);
    expect((await app.request(`/s/${first}`)).status).toBe(404);
  });

  it("deleting the list kills the token and cascades rows", async () => {
    const app = setup();
    const u = newUser();
    const id = await mk(app, u);
    await call(app, u, "POST", `/shortlists/${id}/items`, { establishmentId: est[0] });
    const { token } = await json(await call(app, u, "POST", `/shortlists/${id}/share`));
    await call(app, u, "DELETE", `/shortlists/${id}`);
    expect((await app.request(`/s/${token}`)).status).toBe(404);
    expect(await db.select().from(schema.shareToken).where(eq(schema.shareToken.shortlistId, id))).toHaveLength(0);
    expect(await db.select().from(schema.shortlistItem).where(eq(schema.shortlistItem.shortlistId, id))).toHaveLength(0);
  });

  it("unknown and malformed tokens are 404 with headers", async () => {
    const app = setup();
    for (const t of ["x".repeat(43), "short", "bad token!", "a".repeat(500)]) {
      const r = await app.request(`/s/${encodeURIComponent(t)}`);
      expect(r.status, t).toBe(404);
      expect(await json(r)).toEqual({ error: "not_found" });
      expect(r.headers.get("x-robots-tag")).toBe("noindex");
    }
  });

  it("shared view survives provider failure", async () => {
    const good = setup();
    const u = newUser();
    const id = await mk(good, u);
    await call(good, u, "POST", `/shortlists/${id}/items`, { establishmentId: est[0] });
    const { token } = await json(await call(good, u, "POST", `/shortlists/${id}/share`));
    const r = await setup({ mode: "down" }).request(`/s/${token}`);
    expect(r.status).toBe(200);
    expect((await json(r)).items).toHaveLength(1);
  });
});

describe("errors and types", () => {
  it("unexpected failures are sanitized 500s", async () => {
    const orig = console.error;
    const logged: string[] = [];
    console.error = (...a: unknown[]) => void logged.push(a.join(" "));
    try {
      const app = createApp({
        db: new Proxy({}, { get() { throw new Error("boom postgres://u:pw@host/db"); } }) as unknown as Db,
        google: null, cache: createMemoryCache(), budget: createMemoryBudget({ daily: { google: 1 } }), auth: asUser("u"),
      });
      const r = await app.request("/shortlists");
      expect(r.status).toBe(500);
      expect(await json(r)).toEqual({ error: "internal" });
      expect(logged.join(" ")).not.toContain("pw");
    } finally {
      console.error = orig;
    }
  });

  it("typed client compiles", () => {
    const client = hc<AppType>("http://x");
    expectTypeOf(client.shortlists.$get).toBeFunction();
    expectTypeOf(client.s[":token"].$get).toBeFunction();
  });
});
