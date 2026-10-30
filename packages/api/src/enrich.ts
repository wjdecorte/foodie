import {
  summarizeHealth,
  type Establishment,
  type Inspection,
  type RatingInfo,
  type RestaurantView,
} from "@askkevin/core";
import { ProviderQuotaError, type RatingProvider } from "@askkevin/providers";
import type { Budget } from "./budget";
import { RATING_CACHE_TTL_MS, UNAVAILABLE_CACHE_TTL_MS, type TtlCache } from "./cache";

export interface EnrichRow {
  establishment: Establishment;
  inspections: Inspection[];
}

export interface EnrichDeps {
  google: RatingProvider;
  cache: TtlCache;
  budget: Budget;
  now?: Date;
  signal?: AbortSignal;
  /** Optional hook for provider failures; default no-op. */
  onError?: (err: unknown) => void;
}

const CHUNK_SIZE = 20;

function unavailable(): RatingInfo {
  return {
    provider: "google",
    rating: null,
    reviewCount: null,
    priceTier: null,
    cuisines: [],
    url: "",
    status: "unavailable",
  };
}

/**
 * Adds health summaries and Google ratings to candidate rows. Order-preserving, does not
 * mutate its inputs, and never throws for provider failures (affected ratings become
 * "unavailable"). Known limitation: concurrent calls with the same uncached ids each fetch
 * (cache stampede); sharing in-flight promises is deferred, acceptable for v1. Yelp is not used in v1, so `yelp` is always null.
 */
export async function enrich(rows: readonly EnrichRow[], deps: EnrichDeps): Promise<RestaurantView[]> {
  const { google, cache, budget, signal } = deps;
  const onError = deps.onError ?? (() => undefined);
  const now = deps.now ?? new Date();
  const key = (id: string): string => `google:${id}`;

  const resolved = new Map<string, RatingInfo>();
  const toFetch: string[] = [];
  const seen = new Set<string>();
  for (const { establishment } of rows) {
    const id = establishment.googlePlaceId;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const hit = cache.get<RatingInfo>(key(id));
    if (hit) resolved.set(id, hit);
    else toFetch.push(id);
  }

  let quotaHit = false;
  for (let i = 0; i < toFetch.length; i += CHUNK_SIZE) {
    const chunk = toFetch.slice(i, i + CHUNK_SIZE);
    if (quotaHit || signal?.aborted || !budget.tryConsume("google", chunk.length)) {
      for (const id of chunk) resolved.set(id, unavailable());
      continue;
    }
    try {
      const got = await google.fetchMany(chunk, signal);
      for (const id of chunk) {
        const info = got.get(id);
        if (!info) {
          resolved.set(id, unavailable());
        } else {
          resolved.set(id, info);
          cache.set(
            key(id),
            info,
            info.status === "ok" ? RATING_CACHE_TTL_MS : UNAVAILABLE_CACHE_TTL_MS,
          );
        }
      }
    } catch (err) {
      if (err instanceof ProviderQuotaError) quotaHit = true;
      for (const id of chunk) resolved.set(id, unavailable());
      try {
        onError(err);
      } catch {
        /* a throwing hook must not break enrichment */
      }
    }
  }

  return rows.map(({ establishment, inspections }) => {
    const id = establishment.googlePlaceId;
    const info = id ? (resolved.get(id) ?? unavailable()) : null;
    return {
      establishment,
      health: summarizeHealth(inspections, now),
      google: info ? { ...info, cuisines: [...info.cuisines] } : null,
      yelp: null,
    };
  });
}
