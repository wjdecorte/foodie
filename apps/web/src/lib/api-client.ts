import { hc } from "hono/client";
import type { AppType, DetailResponse, ListResponse, PickResponse } from "@askkevin/api";
import type { RestaurantView } from "@askkevin/core";

/**
 * Typed client for GET /api/restaurants, built on `hc<AppType>` (the API app's own route types).
 * The query is the canonical string from `apiQueryString`; it is passed as an object whose key
 * order is that string's order.
 */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface RestaurantsClientOptions {
  baseUrl?: string;
  fetch?: typeof fetch;
}

export async function fetchRestaurants(
  queryString: string,
  signal?: AbortSignal,
  options: RestaurantsClientOptions = {},
): Promise<ListResponse> {
  const client = hc<AppType>(options.baseUrl ?? "/api", options.fetch ? { fetch: options.fetch } : {});
  const query = Object.fromEntries(new URLSearchParams(queryString));
  const res = await client.restaurants.$get({ query }, signal ? { init: { signal } } : undefined);
  if (!res.ok) throw new ApiError(res.status, `restaurants request failed (${res.status})`);
  const body: unknown = await res.json();
  if (!isListResponse(body)) throw new ApiError(res.status, "unexpected response shape");
  return body;
}

function isListResponse(v: unknown): v is ListResponse {
  if (typeof v !== "object" || v === null) return false;
  const o = v as Record<string, unknown>;
  return Array.isArray(o["items"]) && Array.isArray(o["ratingFilterSkipped"]) && typeof o["mayHaveMore"] === "boolean" && "nextCursor" in o;
}

/** GET /api/restaurants/:id. A 404 (unknown, malformed or non-candidate id) is an ApiError with status 404. */
export async function fetchRestaurant(
  id: string,
  signal?: AbortSignal,
  options: RestaurantsClientOptions = {},
): Promise<DetailResponse> {
  const client = hc<AppType>(options.baseUrl ?? "/api", options.fetch ? { fetch: options.fetch } : {});
  const res = await client.restaurants[":id"].$get({ param: { id: encodeURIComponent(id) } }, signal ? { init: { signal } } : undefined);
  if (!res.ok) throw new ApiError(res.status, `restaurant request failed (${res.status})`);
  const body: unknown = await res.json();
  if (!isDetailResponse(body)) throw new ApiError(res.status, "unexpected response shape");
  return body;
}

function isDetailResponse(v: unknown): v is DetailResponse {
  if (typeof v !== "object" || v === null) return false;
  const o = v as Record<string, unknown>;
  const item = o["item"];
  return (
    typeof item === "object" &&
    item !== null &&
    typeof (item as Record<string, unknown>)["establishment"] === "object" &&
    typeof (item as Record<string, unknown>)["health"] === "object" &&
    Array.isArray(o["inspections"]) &&
    typeof o["sourceUrl"] === "string"
  );
}

/** GET /api/restaurants/pick with the canonical filter query (plus `exclude`). */
export async function fetchPick(queryString: string, signal?: AbortSignal, options: RestaurantsClientOptions = {}): Promise<PickResponse> {
  const client = hc<AppType>(options.baseUrl ?? "/api", options.fetch ? { fetch: options.fetch } : {});
  const query = Object.fromEntries(new URLSearchParams(queryString));
  const res = await client.restaurants.pick.$get({ query }, signal ? { init: { signal } } : undefined);
  if (!res.ok) throw new ApiError(res.status, `pick request failed (${res.status})`);
  const body: unknown = await res.json();
  if (!isPickResponse(body)) throw new ApiError(res.status, "unexpected response shape");
  return body;
}

function isPickResponse(v: unknown): v is PickResponse {
  if (typeof v !== "object" || v === null) return false;
  const o = v as Record<string, unknown>;
  if (typeof o["searchedAll"] !== "boolean") return false;
  const item = o["item"];
  return item === null || (typeof item === "object" && typeof (item as Record<string, unknown>)["establishment"] === "object");
}

/** The most ids one by-ids request may carry (the API's cap). */
export const BY_IDS_MAX = 50;

/**
 * GET /api/restaurants/by-ids for any number of ids, in chunks of BY_IDS_MAX. Returns the views the API knows
 * (unknown and non-candidate ids are simply absent), in request order.
 */
export async function fetchRestaurantsByIds(
  ids: readonly string[],
  signal?: AbortSignal,
  options: RestaurantsClientOptions = {},
): Promise<RestaurantView[]> {
  const client = hc<AppType>(options.baseUrl ?? "/api", options.fetch ? { fetch: options.fetch } : {});
  const out: RestaurantView[] = [];
  for (let i = 0; i < ids.length; i += BY_IDS_MAX) {
    const chunk = ids.slice(i, i + BY_IDS_MAX);
    const res = await client.restaurants["by-ids"].$get({ query: { ids: chunk.join(",") } }, signal ? { init: { signal } } : undefined);
    if (!res.ok) throw new ApiError(res.status, `by-ids request failed (${res.status})`);
    const body: unknown = await res.json();
    const items = typeof body === "object" && body !== null ? (body as Record<string, unknown>)["items"] : undefined;
    if (!Array.isArray(items)) throw new ApiError(res.status, "unexpected response shape");
    out.push(...(items as RestaurantView[]));
  }
  return out;
}
