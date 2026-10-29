/**
 * Google Places API (New) adapter (see ./README.md).
 *
 * COMPLIANCE: ratings and review counts are returned to callers and are NEVER persisted
 * by this package (Google terms allow storing only place IDs, plus short-lived caches).
 * Google-sourced data must be displayed on a Google map or with Google attribution; the
 * adapter exposes `googleMapsUri` as `RatingInfo.url` for attribution / link-back.
 * The API key travels only in the `X-Goog-Api-Key` header, never in a URL, log or error.
 */
import { normalizeCuisine, normalizePrice, type RatingInfo } from "@askkevin/core";
import type { ZodType } from "zod";
import {
  ProviderConfigError,
  ProviderError,
  ProviderQuotaError,
  ProviderRequestError,
  ProviderSchemaError,
  ProviderTimeoutError,
} from "./errors";
import { detailsResponseSchema, lookupResponseSchema, searchResponseSchema } from "./schema";
import type { GoogleOptions, MatchCandidate, MatchProvider, RatingProvider } from "./types";

export const GOOGLE_BASE_URL = "https://places.googleapis.com/v1";
export const SEARCH_FIELD_MASK =
  "places.id,places.displayName,places.formattedAddress,places.location,places.primaryType,places.types,places.businessStatus";
export const DETAILS_FIELD_MASK =
  "id,rating,userRatingCount,priceLevel,primaryType,types,googleMapsUri,businessStatus";
/** Match-only mask for `lookup`: no rating fields, so it bills at the cheap (ID/location) tier. */
export const LOOKUP_FIELD_MASK = "id,displayName,formattedAddress,location,types,primaryType,businessStatus";
const LOCATION_BIAS_RADIUS_M = 500;
const MAX_RESULTS = 5;
const QUOTA_RE = /quota|rate[_ ]?limit|resource_exhausted/i;

interface Raw {
  status: number;
  text: string;
}

const UNAVAILABLE: RatingInfo = {
  provider: "google",
  rating: null,
  reviewCount: null,
  priceTier: null,
  cuisines: [],
  url: "",
  status: "unavailable",
};

function parse<T>(schema: ZodType<T>, text: string): T {
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new ProviderSchemaError("Google response was not JSON", "invalid JSON");
  }
  const r = schema.safeParse(payload);
  if (!r.success) {
    const issues = r.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
    throw new ProviderSchemaError(`Google response did not match the expected shape: ${issues}`, issues);
  }
  return r.data;
}

export function createGoogle(opts: GoogleOptions): RatingProvider & MatchProvider {
  if (!opts.apiKey || opts.apiKey.trim() === "") throw new ProviderConfigError("Google API key is required");
  const apiKey = opts.apiKey;
  const doFetch = opts.fetch ?? fetch;
  const baseUrl = (opts.baseUrl ?? GOOGLE_BASE_URL).replace(/\/+$/, "");
  const timeoutMs = opts.timeoutMs ?? 3000;
  const concurrency = Math.max(1, Math.floor(opts.concurrency ?? 5));

  /** One request with a hard timeout + caller abort; reads the body inside the same deadline. */
  async function request(
    path: string,
    init: { method: "GET" | "POST"; fieldMask: string; body?: unknown },
    signal?: AbortSignal,
  ): Promise<Raw> {
    if (signal?.aborted) throw new ProviderTimeoutError("Google request aborted");
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const onAbort = () => ctrl.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    const aborted = new Promise<never>((_, reject) =>
      ctrl.signal.addEventListener("abort", () => reject(new ProviderTimeoutError("Google request timed out or was aborted")), {
        once: true,
      }),
    );
    aborted.catch(() => undefined); // avoid an unhandled rejection when the request wins
    try {
      return await Promise.race([
        (async (): Promise<Raw> => {
          const res = await doFetch(`${baseUrl}${path}`, {
            method: init.method,
            headers: {
              "X-Goog-Api-Key": apiKey,
              "X-Goog-FieldMask": init.fieldMask,
              Accept: "application/json",
              ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
            },
            ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
            // DOM vs undici AbortSignal typings differ under this tsconfig; same runtime object.
            signal: ctrl.signal as unknown as AbortSignal,
          });
          return { status: res.status, text: await res.text() };
        })(),
        aborted,
      ]);
    } catch (e) {
      if (e instanceof ProviderError) throw e;
      if (ctrl.signal.aborted) throw new ProviderTimeoutError("Google request timed out or was aborted");
      // Deliberately drop the underlying error text: it could embed the request URL/headers.
      throw new ProviderRequestError("Google request failed (network error)", null);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }

  /** Throws a typed error for non-2xx; 404 is left to the caller. */
  function assertOk(raw: Raw): void {
    if (raw.status >= 200 && raw.status < 300) return;
    if (raw.status === 429) throw new ProviderQuotaError("Google quota exceeded (HTTP 429)", 429);
    if (raw.status === 403 && QUOTA_RE.test(raw.text)) {
      throw new ProviderQuotaError("Google quota exceeded (HTTP 403)", 403);
    }
    throw new ProviderRequestError(`Google request failed with HTTP ${raw.status}`, raw.status);
  }

  async function search(q: { name: string; address: string; lat?: number; lng?: number }): Promise<MatchCandidate[]> {
    const located = q.lat !== undefined && q.lng !== undefined;
    const body = {
      textQuery: located ? q.name : `${q.name} ${q.address}`,
      ...(located
        ? {
            locationBias: {
              circle: { center: { latitude: q.lat, longitude: q.lng }, radius: LOCATION_BIAS_RADIUS_M },
            },
          }
        : {}),
      maxResultCount: MAX_RESULTS,
    };
    const raw = await request("/places:searchText", { method: "POST", fieldMask: SEARCH_FIELD_MASK, body });
    assertOk(raw);
    const data = parse(searchResponseSchema, raw.text);
    return (data.places ?? []).map((p) => ({
      id: p.id,
      name: p.displayName.text,
      address: p.formattedAddress ?? "",
      lat: p.location.latitude,
      lng: p.location.longitude,
      types: p.types ?? [],
      primaryType: p.primaryType ?? null,
      businessStatus: p.businessStatus ?? null,
    }));
  }

  async function lookup(placeId: string, signal?: AbortSignal): Promise<MatchCandidate | null> {
    const raw = await request(`/places/${encodeURIComponent(placeId)}`, { method: "GET", fieldMask: LOOKUP_FIELD_MASK }, signal);
    if (raw.status === 404) return null;
    assertOk(raw);
    const d = parse(lookupResponseSchema, raw.text);
    return {
      id: d.id ?? placeId,
      name: d.displayName.text,
      address: d.formattedAddress ?? "",
      lat: d.location.latitude,
      lng: d.location.longitude,
      types: d.types ?? [],
      primaryType: d.primaryType ?? null,
      businessStatus: d.businessStatus ?? null,
    };
  }

  async function fetchOne(id: string, signal?: AbortSignal): Promise<RatingInfo> {
    const raw = await request(`/places/${encodeURIComponent(id)}`, { method: "GET", fieldMask: DETAILS_FIELD_MASK }, signal);
    if (raw.status === 404) return { ...UNAVAILABLE };
    assertOk(raw);
    const d = parse(detailsResponseSchema, raw.text);
    return {
      provider: "google",
      rating: d.rating ?? null,
      reviewCount: d.userRatingCount ?? null,
      priceTier: normalizePrice(d.priceLevel ?? null, null),
      cuisines: normalizeCuisine(d.types ?? []),
      url: d.googleMapsUri ?? "",
      status: "ok",
    };
  }

  async function fetchMany(ids: string[], signal?: AbortSignal): Promise<Map<string, RatingInfo>> {
    const unique = [...new Set(ids)];
    const out = new Map<string, RatingInfo>();
    let next = 0;
    let failed = false;
    async function worker(): Promise<void> {
      while (!failed && next < unique.length) {
        const id = unique[next++]!;
        try {
          out.set(id, await fetchOne(id, signal));
        } catch (e) {
          failed = true;
          throw e;
        }
      }
    }
    const workers = Array.from({ length: Math.min(concurrency, unique.length) }, worker);
    await Promise.all(workers);
    return out;
  }

  return { search, lookup, fetchMany };
}
