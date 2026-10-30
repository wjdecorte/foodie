import { hc } from "hono/client";
import type { AppType, ListResponse } from "@askkevin/api";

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
