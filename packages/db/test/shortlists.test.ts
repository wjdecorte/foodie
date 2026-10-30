import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema, type Db } from "../src/index.ts";
import {
  addItem,
  createOrGetShare,
  createShortlist,
  deleteShortlist,
  getShortlist,
  getSharedShortlist,
  listShortlists,
  mergeIntoDefault,
  removeItem,
  renameShortlist,
  revokeShare,
  setOrder,
} from "../src/shortlists.ts";
import { createTestDb } from "./harness.ts";

let db: Db;
let close: () => Promise<void>;
const est: string[] = [];
let nonCandidate = "";

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  for (let i = 0; i < 4; i++) {
    const [r] = await db
      .insert(schema.establishment)
      .values({ dphId: `e${i}`, name: `e${i}`, address: "x", city: "Cumming", county: "Forsyth", area: "forsyth", lat: 34.2, lng: -84.1 })
      .returning({ id: schema.establishment.id });
    est.push(r!.id);
  }
  const [n] = await db
    .insert(schema.establishment)
    .values({ dphId: "nc", name: "nc", address: "x", city: "Atlanta", county: "Fulton" })
    .returning({ id: schema.establishment.id });
  nonCandidate = n!.id;
});
afterAll(async () => {
  await close?.();
});

describe("shortlists db layer", () => {
  it("creates, lists newest first, renames, deletes with ownership scoping", async () => {
    const a = (await createShortlist(db, "u1", "A")) as { id: string };
    const b = (await createShortlist(db, "u1", "B")) as { id: string };
    expect((await listShortlists(db, "u1")).map((s) => s.name)).toEqual(["B", "A"]);
    expect(await listShortlists(db, "other")).toEqual([]);
    expect(await renameShortlist(db, "other", a.id, "X")).toBeNull();
    expect((await renameShortlist(db, "u1", a.id, "A2"))?.name).toBe("A2");
    expect(await renameShortlist(db, "u1", "not-a-uuid", "X")).toBeNull();
    expect(await deleteShortlist(db, "other", b.id)).toBe(false);
    expect(await deleteShortlist(db, "u1", "nope")).toBe(false);
    expect(await deleteShortlist(db, "u1", b.id)).toBe(true);
    expect(await getShortlist(db, "u1", b.id)).toBeNull();
  });

  it("enforces the 20-list limit", async () => {
    for (let i = 0; i < 20; i++) expect(typeof (await createShortlist(db, "lim", `l${i}`))).toBe("object");
    expect(await createShortlist(db, "lim", "one too many")).toBe("limit_reached");
  });

  it("adds idempotently in order, rejects non-candidates, reorders by permutation", async () => {
    const l = (await createShortlist(db, "u2", "L")) as { id: string };
    expect(await addItem(db, "u2", l.id, est[0]!)).toBe("added");
    expect(await addItem(db, "u2", l.id, est[0]!)).toBe("exists");
    expect(await addItem(db, "u2", l.id, est[1]!)).toBe("added");
    expect(await addItem(db, "u2", l.id, nonCandidate)).toBe("not_candidate");
    expect(await addItem(db, "u2", l.id, "bad")).toBe("not_candidate");
    expect(await addItem(db, "intruder", l.id, est[2]!)).toBeNull();
    expect((await getShortlist(db, "u2", l.id))!.establishmentIds).toEqual([est[0], est[1]]);
    expect(await setOrder(db, "u2", l.id, [est[1]!, est[0]!])).toBe("ok");
    expect((await getShortlist(db, "u2", l.id))!.establishmentIds).toEqual([est[1], est[0]]);
    expect(await setOrder(db, "u2", l.id, [est[1]!])).toBe("mismatch");
    expect(await setOrder(db, "u2", l.id, [est[1]!, est[1]!])).toBe("mismatch");
    expect(await setOrder(db, "u2", l.id, [est[1]!, est[2]!])).toBe("mismatch");
    expect(await setOrder(db, "intruder", l.id, [est[1]!, est[0]!])).toBeNull();
    expect(await removeItem(db, "intruder", l.id, est[0]!)).toBe(false);
    expect(await removeItem(db, "u2", l.id, est[0]!)).toBe(true);
    expect(await removeItem(db, "u2", l.id, est[0]!)).toBe(true);
    expect(await removeItem(db, "u2", l.id, "junk")).toBe(true);
    expect((await getShortlist(db, "u2", l.id))!.establishmentIds).toEqual([est[1]]);
  });

  it("enforces the 200-item limit", async () => {
    const rows = Array.from({ length: 200 }, (_, i) => ({
      dphId: `bulk${i}`, name: `bulk${i}`, address: "x", city: "Cumming", county: "Forsyth", area: "forsyth" as const, lat: 34.2, lng: -84.1,
    }));
    const made = await db.insert(schema.establishment).values(rows).returning({ id: schema.establishment.id });
    const ids = made.map((m) => m.id);
    const m1 = await mergeIntoDefault(db, "u3", ids);
    expect(m1.added).toBe(200);
    const biggest = (await listShortlists(db, "u3")).find((s) => s.id === m1.shortlistId)!;
    expect(biggest.itemCount).toBe(200);
    expect(await addItem(db, "u3", m1.shortlistId, est[0]!)).toBe("full");
    const over = await mergeIntoDefault(db, "u3", [est[0]!]);
    expect(over).toMatchObject({ added: 0, ignored: 1 });
  });

  it("merge: oldest list, creates default, idempotent, concurrent-safe, ignores bad ids", async () => {
    const first = await mergeIntoDefault(db, "u4", [est[0]!, est[0]!, nonCandidate, "bad", est[1]!]);
    expect(first).toMatchObject({ added: 2, ignored: 2 });
    const lists = await listShortlists(db, "u4");
    expect(lists).toHaveLength(1);
    expect(lists[0]!.name).toBe("My shortlist");
    const again = await mergeIntoDefault(db, "u4", [est[0]!, est[1]!]);
    expect(again).toMatchObject({ shortlistId: first.shortlistId, added: 0, ignored: 0 });
    await Promise.all([mergeIntoDefault(db, "u5", est), mergeIntoDefault(db, "u5", est)]);
    const l5 = await listShortlists(db, "u5");
    expect(l5).toHaveLength(1);
    expect(l5[0]!.itemCount).toBe(est.length);
    // oldest list wins when several exist
    const old = (await createShortlist(db, "u6", "old")) as { id: string };
    await createShortlist(db, "u6", "new");
    expect((await mergeIntoDefault(db, "u6", [est[0]!])).shortlistId).toBe(old.id);
  });

  it("shares, rotates after revoke, and dies with the list", async () => {
    const l = (await createShortlist(db, "u7", "S")) as { id: string };
    await addItem(db, "u7", l.id, est[0]!);
    expect(await createOrGetShare(db, "other", l.id, "tokX")).toBeNull();
    expect(await createOrGetShare(db, "u7", l.id, "tok1")).toBe("tok1");
    expect(await createOrGetShare(db, "u7", l.id, "tok2")).toBe("tok1");
    expect((await listShortlists(db, "u7"))[0]!.shared).toBe(true);
    expect(await getSharedShortlist(db, "tok1")).toEqual({ name: "S", establishmentIds: [est[0]] });
    expect(await revokeShare(db, "other", l.id)).toBe(false);
    expect(await revokeShare(db, "u7", l.id)).toBe(true);
    expect(await revokeShare(db, "u7", l.id)).toBe(true);
    expect(await getSharedShortlist(db, "tok1")).toBeNull();
    expect((await listShortlists(db, "u7"))[0]!.shared).toBe(false);
    expect(await createOrGetShare(db, "u7", l.id, "tok3")).toBe("tok3");
    expect(await getSharedShortlist(db, "tok1")).toBeNull();
    expect(await getSharedShortlist(db, "tok3")).not.toBeNull();
    await deleteShortlist(db, "u7", l.id);
    expect(await getSharedShortlist(db, "tok3")).toBeNull();
    expect(await db.select().from(schema.shareToken).where(eq(schema.shareToken.token, "tok3"))).toHaveLength(0);
    expect(await db.select().from(schema.shortlistItem).where(eq(schema.shortlistItem.shortlistId, l.id))).toHaveLength(0);
  });
});
