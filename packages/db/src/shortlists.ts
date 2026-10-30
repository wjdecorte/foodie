// Shortlists and share links. Every user-scoped function takes the owner's userId and
// treats another user's list exactly like a missing one (null/false), so callers answer 404.
// Mutations run in a transaction holding a per-user advisory lock, which keeps the
// limit checks, position numbering and default-list creation race-free.
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "./client.ts";
import { getCandidatesByIds } from "./candidates.ts";
import { shareToken, shortlist, shortlistItem } from "./schema.ts";

export const MAX_SHORTLISTS = 20;
export const MAX_ITEMS = 200;
export const DEFAULT_SHORTLIST_NAME = "My shortlist";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ShortlistSummary {
  id: string;
  name: string;
  itemCount: number;
  createdAt: string;
  shared: boolean;
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Conn = Db | Tx;

async function lockUser(tx: Tx, userId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
}

async function summary(db: Conn, userId: string, id: string): Promise<ShortlistSummary | null> {
  if (!UUID_RE.test(id)) return null;
  const rows = await summaries(db, userId, id);
  return rows[0] ?? null;
}

async function summaries(db: Conn, userId: string, id?: string): Promise<ShortlistSummary[]> {
  const rows = await db
    .select({
      id: shortlist.id,
      name: shortlist.name,
      createdAt: shortlist.createdAt,
      itemCount: sql<number>`(select count(*)::int from ${shortlistItem} where ${shortlistItem.shortlistId} = ${shortlist.id})`,
      shared: sql<boolean>`exists (select 1 from ${shareToken} where ${shareToken.shortlistId} = ${shortlist.id} and ${shareToken.revokedAt} is null)`,
    })
    .from(shortlist)
    .where(and(eq(shortlist.userId, userId), id ? eq(shortlist.id, id.toLowerCase()) : undefined))
    .orderBy(sql`${shortlist.createdAt} desc`, sql`${shortlist.id} desc`);
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
}

/** Newest first. */
export function listShortlists(db: Db, userId: string): Promise<ShortlistSummary[]> {
  return summaries(db, userId);
}

export async function createShortlist(
  db: Db,
  userId: string,
  name: string,
): Promise<ShortlistSummary | "limit_reached"> {
  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    const [{ n }] = (await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(shortlist)
      .where(eq(shortlist.userId, userId))) as [{ n: number }];
    if (n >= MAX_SHORTLISTS) return "limit_reached" as const;
    const [row] = await tx.insert(shortlist).values({ userId, name }).returning({ id: shortlist.id });
    return (await summary(tx, userId, row!.id))!;
  });
}

/** The list plus its establishment ids in position order. */
export async function getShortlist(
  db: Db,
  userId: string,
  id: string,
): Promise<{ shortlist: ShortlistSummary; establishmentIds: string[] } | null> {
  const s = await summary(db, userId, id);
  if (!s) return null;
  const items = await db
    .select({ id: shortlistItem.establishmentId })
    .from(shortlistItem)
    .where(eq(shortlistItem.shortlistId, s.id))
    .orderBy(asc(shortlistItem.position), asc(shortlistItem.addedAt));
  return { shortlist: s, establishmentIds: items.map((i) => i.id) };
}

export async function renameShortlist(db: Db, userId: string, id: string, name: string): Promise<ShortlistSummary | null> {
  if (!UUID_RE.test(id)) return null;
  const res = await db
    .update(shortlist)
    .set({ name })
    .where(and(eq(shortlist.id, id.toLowerCase()), eq(shortlist.userId, userId)))
    .returning({ id: shortlist.id });
  return res.length ? summary(db, userId, id) : null;
}

/** Cascades to items and the share row. */
export async function deleteShortlist(db: Db, userId: string, id: string): Promise<boolean> {
  if (!UUID_RE.test(id)) return false;
  const res = await db
    .delete(shortlist)
    .where(and(eq(shortlist.id, id.toLowerCase()), eq(shortlist.userId, userId)))
    .returning({ id: shortlist.id });
  return res.length > 0;
}

async function owned(tx: Tx, userId: string, id: string): Promise<string | null> {
  if (!UUID_RE.test(id)) return null;
  const [row] = await tx
    .select({ id: shortlist.id })
    .from(shortlist)
    .where(and(eq(shortlist.id, id.toLowerCase()), eq(shortlist.userId, userId)));
  return row?.id ?? null;
}

async function insertIds(tx: Tx, listId: string, ids: string[]): Promise<number> {
  const [{ n, max }] = (await tx
    .select({ n: sql<number>`count(*)::int`, max: sql<number>`coalesce(max(${shortlistItem.position}), -1)::int` })
    .from(shortlistItem)
    .where(eq(shortlistItem.shortlistId, listId))) as [{ n: number; max: number }];
  const existing = new Set(
    (await tx.select({ id: shortlistItem.establishmentId }).from(shortlistItem).where(eq(shortlistItem.shortlistId, listId))).map(
      (r) => r.id,
    ),
  );
  const fresh = ids.filter((i) => !existing.has(i)).slice(0, Math.max(0, MAX_ITEMS - n));
  if (fresh.length === 0) return 0;
  const res = await tx
    .insert(shortlistItem)
    .values(fresh.map((establishmentId, i) => ({ shortlistId: listId, establishmentId, position: max + 1 + i })))
    .onConflictDoNothing()
    .returning({ id: shortlistItem.establishmentId });
  return res.length;
}

/**
 * Appends a candidate at the end. "exists" = already on the list (idempotent).
 * null = list missing/not yours; "not_candidate" = unknown or non-candidate establishment.
 */
export async function addItem(
  db: Db,
  userId: string,
  id: string,
  establishmentId: string,
): Promise<"added" | "exists" | "full" | "not_candidate" | null> {
  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    const listId = await owned(tx, userId, id);
    if (!listId) return null;
    if (!UUID_RE.test(establishmentId)) return "not_candidate" as const;
    const [cand] = await getCandidatesByIds(tx as unknown as Db, [establishmentId]);
    if (!cand) return "not_candidate" as const;
    const estId = cand.establishment.id;
    const [dup] = await tx
      .select({ id: shortlistItem.establishmentId })
      .from(shortlistItem)
      .where(and(eq(shortlistItem.shortlistId, listId), eq(shortlistItem.establishmentId, estId)));
    if (dup) return "exists" as const;
    const [{ n }] = (await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(shortlistItem)
      .where(eq(shortlistItem.shortlistId, listId))) as [{ n: number }];
    if (n >= MAX_ITEMS) return "full" as const;
    await insertIds(tx, listId, [estId]);
    return "added" as const;
  });
}

/** Idempotent; false only when the list is missing or not yours. */
export async function removeItem(db: Db, userId: string, id: string, establishmentId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    const listId = await owned(tx, userId, id);
    if (!listId) return false;
    if (UUID_RE.test(establishmentId)) {
      await tx
        .delete(shortlistItem)
        .where(and(eq(shortlistItem.shortlistId, listId), eq(shortlistItem.establishmentId, establishmentId.toLowerCase())));
    }
    return true;
  });
}

/** `ids` must be a permutation of the current items; otherwise "mismatch". null = list missing. */
export async function setOrder(db: Db, userId: string, id: string, ids: string[]): Promise<"ok" | "mismatch" | null> {
  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    const listId = await owned(tx, userId, id);
    if (!listId) return null;
    const current = (await tx.select({ id: shortlistItem.establishmentId }).from(shortlistItem).where(eq(shortlistItem.shortlistId, listId))).map(
      (r) => r.id,
    );
    const wanted = ids.map((i) => i.toLowerCase());
    if (new Set(wanted).size !== wanted.length || wanted.length !== current.length || !wanted.every((i) => current.includes(i))) {
      return "mismatch" as const;
    }
    for (const [position, estId] of wanted.entries()) {
      await tx
        .update(shortlistItem)
        .set({ position })
        .where(and(eq(shortlistItem.shortlistId, listId), eq(shortlistItem.establishmentId, estId)));
    }
    return "ok" as const;
  });
}

/**
 * Merges establishment ids into the user's default list (the oldest; "My shortlist" is created if none).
 * Idempotent. Non-candidates, malformed ids and anything beyond the item cap are counted as ignored.
 */
export async function mergeIntoDefault(
  db: Db,
  userId: string,
  ids: string[],
): Promise<{ shortlistId: string; added: number; ignored: number }> {
  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    let [def] = await tx
      .select({ id: shortlist.id })
      .from(shortlist)
      .where(eq(shortlist.userId, userId))
      .orderBy(asc(shortlist.createdAt), asc(shortlist.id))
      .limit(1);
    if (!def) {
      [def] = await tx.insert(shortlist).values({ userId, name: DEFAULT_SHORTLIST_NAME }).returning({ id: shortlist.id });
    }
    const listId = def!.id;
    const unique = [...new Set(ids.map((i) => i.toLowerCase()))];
    const cands = (await getCandidatesByIds(tx as unknown as Db, unique)).map((c) => c.establishment.id);
    const added = await insertIds(tx, listId, cands);
    // Candidates already on the list are neither added nor ignored; ignored = non-candidates, malformed ids, or over the cap.
    const onList = cands.length
      ? await tx
          .select({ id: shortlistItem.establishmentId })
          .from(shortlistItem)
          .where(and(eq(shortlistItem.shortlistId, listId), inArray(shortlistItem.establishmentId, cands)))
      : [];
    const ignored = unique.length - onList.length;
    return { shortlistId: listId, added, ignored };
  });
}

/** Active token for the list, creating or rotating one as needed. null = list missing/not yours. */
export async function createOrGetShare(db: Db, userId: string, id: string, newToken: string): Promise<string | null> {
  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    const listId = await owned(tx, userId, id);
    if (!listId) return null;
    const [row] = await tx.select().from(shareToken).where(eq(shareToken.shortlistId, listId));
    if (row && !row.revokedAt) return row.token;
    if (row) {
      await tx
        .update(shareToken)
        .set({ token: newToken, revokedAt: null, createdAt: new Date() })
        .where(eq(shareToken.shortlistId, listId));
    } else {
      await tx.insert(shareToken).values({ token: newToken, shortlistId: listId });
    }
    return newToken;
  });
}

/** Idempotent; false only when the list is missing or not yours. */
export async function revokeShare(db: Db, userId: string, id: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    const listId = await owned(tx, userId, id);
    if (!listId) return false;
    await tx
      .update(shareToken)
      .set({ revokedAt: new Date() })
      .where(and(eq(shareToken.shortlistId, listId), isNull(shareToken.revokedAt)));
    return true;
  });
}

/** Public lookup: name and establishment ids only (never the owner). null for unknown or revoked tokens. */
export async function getSharedShortlist(
  db: Db,
  token: string,
): Promise<{ name: string; establishmentIds: string[] } | null> {
  const [row] = await db
    .select({ id: shortlist.id, name: shortlist.name })
    .from(shareToken)
    .innerJoin(shortlist, eq(shortlist.id, shareToken.shortlistId))
    .where(and(eq(shareToken.token, token), isNull(shareToken.revokedAt)));
  if (!row) return null;
  const items = await db
    .select({ id: shortlistItem.establishmentId })
    .from(shortlistItem)
    .where(eq(shortlistItem.shortlistId, row.id))
    .orderBy(asc(shortlistItem.position), asc(shortlistItem.addedAt));
  return { name: row.name, establishmentIds: items.map((i) => i.id) };
}
