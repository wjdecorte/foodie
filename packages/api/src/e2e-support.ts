import type { PriceTier, RatingInfo } from "@askkevin/core";
import type { RatingProvider } from "@askkevin/providers";

/*
 * TEST SUPPORT ONLY. A deterministic stand-in for Google Places used by the Playwright e2e
 * suite (apps/web/e2e). It is wired into the API route only when
 *
 *     process.env.NODE_ENV !== "production"  AND  process.env.ASK_KEVIN_E2E_FAKE_GOOGLE === "1"
 *
 * and the factory itself re-checks that guard and throws otherwise, so a production build cannot
 * construct it even if the wiring were wrong. Nothing here calls the network.
 */

export const FAKE_PLACE_PREFIX = "fake-";

/** Cuisine tags the fake reports (a subset of core's normalizeCuisine vocabulary). */
export const FAKE_CUISINES = [
  "italian",
  "mexican",
  "thai",
  "barbecue",
  "japanese",
  "american",
  "pizza",
  "indian",
  "chinese",
  "mediterranean",
] as const;

const TIERS: ReadonlyArray<PriceTier | null> = [1, 2, 2, 3, 4, null];

type Env = Record<string, string | undefined>;

/** Reads NODE_ENV at runtime (not build-time inlined): it is "production" under `next start` and on Vercel. */
export function e2eFakeGoogleEnabled(env: Env = process.env): boolean {
  return env["NODE_ENV"] !== "production" && env["ASK_KEVIN_E2E_FAKE_GOOGLE"] === "1";
}

/** FNV-1a with a final avalanche, so neighbouring ids give unrelated values. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Rating, review count, price tier and cuisine derived only from the place id. */
export function fakeRatingFor(placeId: string): RatingInfo {
  const h = hash(placeId);
  return {
    provider: "google",
    rating: (30 + ((h >>> 8) % 21)) / 10,
    reviewCount: 8 + ((h >>> 13) % 1200),
    priceTier: TIERS[(h >>> 4) % TIERS.length] ?? null,
    cuisines: [FAKE_CUISINES[h % FAKE_CUISINES.length]!],
    url: `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(placeId)}`,
    status: "ok",
  };
}

export function createFakeGoogleForE2E(env: Env = process.env): RatingProvider {
  if (env["NODE_ENV"] === "production") {
    throw new Error("createFakeGoogleForE2E must never be used in production");
  }
  if (!e2eFakeGoogleEnabled(env)) {
    throw new Error("createFakeGoogleForE2E requires ASK_KEVIN_E2E_FAKE_GOOGLE=1");
  }
  return {
    async fetchMany(ids) {
      const out = new Map<string, RatingInfo>();
      for (const id of ids) if (id.startsWith(FAKE_PLACE_PREFIX)) out.set(id, fakeRatingFor(id));
      return out;
    },
  };
}

/** The provider to use for e2e, or null when the guard is off (the normal case). */
export function selectE2eFakeGoogle(env: Env = process.env): RatingProvider | null {
  return e2eFakeGoogleEnabled(env) ? createFakeGoogleForE2E(env) : null;
}
