export interface TtlCache {
  get<T>(key: string): T | undefined;
  set<T>(key: string, value: T, ttlMs: number): void;
}

/**
 * TTL for cached rating/review-count data. Kept short because Google's terms restrict
 * caching of Places content; verify the allowed TTL before any public launch (spec risk 3).
 * Rating data is cached in memory only and never persisted to the database.
 */
export const RATING_CACHE_TTL_MS = 60 * 60 * 1000;

/** Upper bound for caching a provider-reported "unavailable" result (e.g. a 404 place). */
export const UNAVAILABLE_CACHE_TTL_MS = 5 * 60 * 1000;

export interface MemoryCacheOptions {
  now?: () => number;
  /** Default 5000. Least-recently-used entries are evicted beyond this. */
  maxEntries?: number;
}

/** In-memory cache with lazy expiry and LRU eviction. Per-instance (not shared). */
export function createMemoryCache(opts: MemoryCacheOptions = {}): TtlCache {
  const now = opts.now ?? Date.now;
  const max = opts.maxEntries ?? 5000;
  const store = new Map<string, { value: unknown; expiresAt: number }>();
  return {
    get<T>(key: string): T | undefined {
      const e = store.get(key);
      if (!e) return undefined;
      if (e.expiresAt <= now()) {
        store.delete(key);
        return undefined;
      }
      store.delete(key);
      store.set(key, e); // refresh recency
      return e.value as T;
    },
    set<T>(key: string, value: T, ttlMs: number): void {
      store.delete(key);
      store.set(key, { value, expiresAt: now() + ttlMs });
      while (store.size > max) {
        const oldest = store.keys().next().value as string;
        store.delete(oldest);
      }
    },
  };
}
