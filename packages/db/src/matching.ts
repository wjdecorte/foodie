// Google matching for DPH establishments (spec 4.1, 7.5).
//
// Intended cadence: roughly weekly. Two phases per run, with separate caps (`refreshLimit`,
// default 500, for refresh; `limit`, default 100, for matching) so a stale backlog cannot starve
// matching and matching cannot starve the 30-day coordinate refresh. Refresh runs first. At
// ~500 refreshes a week and a 28-day threshold, up to ~2000 matched rows stay compliant; raise
// `refreshLimit` or run more often for a larger catalogue.
//  1. Coordinate refresh. Google's terms let us store coordinates for at most 30 days, so any
//     matched row whose coords_refreshed_at is NULL or older than `refreshAfterDays` (28) is
//     re-read with Place Details. A place that is gone (404) or CLOSED_PERMANENTLY has its
//     match cleared and match_attempted_at reset so it is re-matched on the next run.
//  2. Matching. Unmatched rows never tried (or last tried > `retryAfterDays` ago) are searched
//     by name + street address (DPH rows have no coordinates). The best food-place candidate
//     scores >= MATCH_THRESHOLD => stored; best >= REVIEW_MIN (0.6) => top three go to match_review;
//     otherwise rejected. Every outcome stamps match_attempted_at so rows are not re-queried
//     every run, except provider errors, which leave it untouched so the row is retried.
//
// Quota/timeout errors end the run quietly (progress so far is kept); anything that is not a
// ProviderError is a bug and is rethrown.
import { normalizeCuisine } from "@askkevin/core";
import {
  isFoodPlace,
  MATCH_THRESHOLD,
  matchScore,
  ProviderError,
  ProviderQuotaError,
  ProviderTimeoutError,
  type MatchCandidate,
  type MatchProvider,
} from "@askkevin/providers";
import { and, asc, desc, eq, isNotNull, isNull, lt, notInArray, or, sql } from "drizzle-orm";
import type { Db } from "./client.ts";
import { cuisineTag, establishment, establishmentCuisine, matchReview } from "./schema.ts";

const DAY_MS = 86_400_000;
/** Lowest score worth a human look. */
export const REVIEW_MIN = 0.6;
const REVIEW_MAX_CANDIDATES = 3;
const PG_UNIQUE_VIOLATION = "23505";

export interface RunMatchingDeps {
  db: Db;
  google: MatchProvider;
  now: Date;
  limit?: number;
  /** Cap on coordinate refreshes per run; default 500. */
  refreshLimit?: number;
  refreshAfterDays?: number;
  retryAfterDays?: number;
}

export interface RunMatchingResult {
  matched: number;
  queued: number;
  rejected: number;
  refreshed: number;
  cleared: number;
  errors: number;
}

function uniqueViolation(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } };
  return (err.cause?.code ?? err.code) === PG_UNIQUE_VIOLATION;
}

export async function runMatching(deps: RunMatchingDeps): Promise<RunMatchingResult> {
  const { db, google, now } = deps;
  const limit = deps.limit ?? 100;
  const refreshLimit = deps.refreshLimit ?? 500;
  const refreshBefore = new Date(now.getTime() - (deps.refreshAfterDays ?? 28) * DAY_MS);
  const retryBefore = new Date(now.getTime() - (deps.retryAfterDays ?? 30) * DAY_MS);
  const result: RunMatchingResult = { matched: 0, queued: 0, rejected: 0, refreshed: 0, cleared: 0, errors: 0 };
  const clearedNow: string[] = [];

  /** Runs one establishment's work; returns false when the whole run must stop. */
  async function guarded(work: () => Promise<void>): Promise<boolean> {
    try {
      await work();
      return true;
    } catch (e) {
      if (e instanceof ProviderQuotaError || e instanceof ProviderTimeoutError) return false;
      if (e instanceof ProviderError) {
        result.errors++;
        return true;
      }
      throw e;
    }
  }

  // Phase 1: coordinate refresh.
  const stale = await db
    .select({ id: establishment.id, placeId: establishment.googlePlaceId })
    .from(establishment)
    .where(
      and(
        isNotNull(establishment.googlePlaceId),
        or(isNull(establishment.coordsRefreshedAt), lt(establishment.coordsRefreshedAt, refreshBefore)),
      ),
    )
    .orderBy(asc(establishment.id))
    .limit(refreshLimit);

  for (const row of stale) {
    const ok = await guarded(async () => {
      const found = await google.lookup(row.placeId!);
      if (found && found.businessStatus !== "CLOSED_PERMANENTLY") {
        await db.transaction(async (tx) => {
          await tx
            .update(establishment)
            .set({ lat: found.lat, lng: found.lng, coordsRefreshedAt: now, updatedAt: now })
            .where(eq(establishment.id, row.id));
          await replaceCuisineTags(tx, row.id, found);
        });
        result.refreshed++;
      } else {
        await db.transaction(async (tx) => {
          await tx
            .update(establishment)
            .set({
              googlePlaceId: null,
              matchConfidence: null,
              lat: null,
              lng: null,
              coordsRefreshedAt: null,
              matchAttemptedAt: null,
              updatedAt: now,
            })
            .where(eq(establishment.id, row.id));
          await dropPendingReviews(tx, row.id);
          await tx.delete(establishmentCuisine).where(eq(establishmentCuisine.establishmentId, row.id));
        });
        clearedNow.push(row.id);
        result.cleared++;
      }
    });
    if (!ok) return result;
  }

  // Phase 2: match unmatched establishments.
  const todo = await db
    .select({
      id: establishment.id,
      name: establishment.name,
      address: establishment.address,
      city: establishment.city,
    })
    .from(establishment)
    .where(
      and(
        isNull(establishment.googlePlaceId),
        or(isNull(establishment.matchAttemptedAt), lt(establishment.matchAttemptedAt, retryBefore)),
        clearedNow.length > 0 ? notInArray(establishment.id, clearedNow) : undefined,
      ),
    )
    .orderBy(asc(establishment.id))
    .limit(limit);

  for (const row of todo) {
    const ok = await guarded(async () => {
      const query = { name: row.name, address: `${row.address}, ${row.city}, GA` };
      const candidates = await google.search(query);
      const scored = candidates
        .filter((c) => isFoodPlace(c) && c.businessStatus !== "CLOSED_PERMANENTLY")
        .map((c) => ({ c, score: matchScore(query, c) }))
        .sort((a, b) => b.score - a.score);
      const best = scored[0];

      if (best && best.score >= MATCH_THRESHOLD && (await assign(db, row.id, best.c, best.score, now))) {
        result.matched++;
        return;
      }
      const reviewable = scored.filter((s) => s.score >= REVIEW_MIN).slice(0, REVIEW_MAX_CANDIDATES);
      if (reviewable.length === 0) {
        await db.update(establishment).set({ matchAttemptedAt: now, updatedAt: now }).where(eq(establishment.id, row.id));
        result.rejected++;
        return;
      }
      await db.transaction(async (tx) => {
        await tx
          .insert(matchReview)
          .values(
            reviewable.map((s) => ({
              establishmentId: row.id,
              provider: "google" as const,
              candidateId: s.c.id,
              candidateName: s.c.name,
              candidateAddress: s.c.address,
              score: s.score,
            })),
          )
          .onConflictDoNothing();
        await tx.update(establishment).set({ matchAttemptedAt: now, updatedAt: now }).where(eq(establishment.id, row.id));
      });
      result.queued++;
    });
    if (!ok) return result;
  }
  return result;
}

/** One transaction; false when another establishment already owns the candidate id. */
async function assign(db: Db, id: string, c: MatchCandidate, score: number, now: Date): Promise<boolean> {
  try {
    return await db.transaction(async (tx) => {
      const updated = await tx
        .update(establishment)
        .set({
          googlePlaceId: c.id,
          matchConfidence: score,
          lat: c.lat,
          lng: c.lng,
          coordsRefreshedAt: now,
          matchAttemptedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(establishment.id, id),
            sql`NOT EXISTS (SELECT 1 FROM ${establishment} o WHERE o.google_place_id = ${c.id} AND o.id <> ${id})`,
          ),
        )
        .returning({ id: establishment.id });
      if (updated.length === 0) return false;
      await dropPendingReviews(tx, id);
      await replaceCuisineTags(tx, id, c);
      return true;
    });
  } catch (e) {
    if (uniqueViolation(e)) return false; // lost a race for the same place id
    throw e;
  }
}

export interface PendingReview {
  id: string;
  establishmentId: string;
  establishmentName: string;
  establishmentAddress: string;
  establishmentCity: string;
  candidateId: string;
  candidateName: string;
  candidateAddress: string;
  score: number;
}

/** Pending Google review rows with their establishment, best score first. */
export async function listPendingReviews(db: Db): Promise<PendingReview[]> {
  return db
    .select({
      id: matchReview.id,
      establishmentId: matchReview.establishmentId,
      establishmentName: establishment.name,
      establishmentAddress: establishment.address,
      establishmentCity: establishment.city,
      candidateId: matchReview.candidateId,
      candidateName: matchReview.candidateName,
      candidateAddress: matchReview.candidateAddress,
      score: matchReview.score,
    })
    .from(matchReview)
    .innerJoin(establishment, eq(establishment.id, matchReview.establishmentId))
    .where(and(eq(matchReview.provider, "google"), eq(matchReview.status, "pending")))
    .orderBy(desc(matchReview.score), asc(matchReview.id));
}

export type ReviewOutcome = "accepted" | "rejected" | "conflict" | "gone" | "not_found";

/**
 * Decides one pending review. Accept re-reads the place (fresh coordinates and types, which the
 * review row does not hold) and stores it with the review's score; a place that is gone, closed,
 * or already owned by another establishment leaves the establishment alone and rejects the row.
 * Provider errors propagate.
 */
export async function resolveReview(deps: {
  db: Db;
  google: MatchProvider;
  now: Date;
  reviewId: string;
  decision: "accept" | "reject";
}): Promise<ReviewOutcome> {
  const { db, google, now, reviewId, decision } = deps;
  const [rv] = await db
    .select()
    .from(matchReview)
    .where(and(eq(matchReview.id, reviewId), eq(matchReview.provider, "google"), eq(matchReview.status, "pending")));
  if (!rv) return "not_found";
  const mark = (status: "accepted" | "rejected") =>
    db.update(matchReview).set({ status }).where(eq(matchReview.id, rv.id));
  if (decision === "reject") {
    await mark("rejected");
    return "rejected";
  }
  const found = await google.lookup(rv.candidateId);
  if (!found || found.businessStatus === "CLOSED_PERMANENTLY") {
    await mark("rejected");
    return "gone";
  }
  // Mark first so assign's dropPendingReviews (pending only) keeps this row as the record.
  await mark("accepted");
  if (await assign(db, rv.establishmentId, found, rv.score, now)) return "accepted";
  await mark("rejected");
  return "conflict";
}

/** A matched or cleared establishment has no use for its still-pending Google review rows. */
async function dropPendingReviews(tx: Pick<Db, "delete">, establishmentId: string): Promise<void> {
  await tx
    .delete(matchReview)
    .where(
      and(
        eq(matchReview.establishmentId, establishmentId),
        eq(matchReview.provider, "google"),
        eq(matchReview.status, "pending"),
      ),
    );
}

/**
 * Stores the establishment's normalized cuisine tags (from the Google place types), replacing
 * any previous set. normalizeCuisine always yields at least "other", so the vocabulary FK holds.
 */
async function replaceCuisineTags(
  tx: Pick<Db, "insert" | "delete">,
  establishmentId: string,
  c: Pick<MatchCandidate, "types" | "primaryType">,
): Promise<void> {
  const tags = normalizeCuisine(c.primaryType ? [...c.types, c.primaryType] : c.types);
  await tx
    .insert(cuisineTag)
    .values(tags.map((slug) => ({ slug })))
    .onConflictDoNothing();
  await tx.delete(establishmentCuisine).where(eq(establishmentCuisine.establishmentId, establishmentId));
  await tx.insert(establishmentCuisine).values(tags.map((cuisineSlug) => ({ establishmentId, cuisineSlug })));
}
