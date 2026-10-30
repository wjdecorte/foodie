import { describe, expect, it, vi } from "vitest";
import { ApiError, BY_IDS_MAX, fetchPick, fetchRestaurant, fetchRestaurants, fetchRestaurantsByIds } from "./api-client";

const ok = { items: [], nextCursor: null, ratingFilterSkipped: [], mayHaveMore: false };
const json = (body: unknown, status = 200) =>
  vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

describe("fetchRestaurants", () => {
  it("sends the canonical query, in order, to /api/restaurants", async () => {
    const f = json(ok);
    const out = await fetchRestaurants("cuisines=italian&priceMin=2&minGrade=A", undefined, { baseUrl: "http://x/api", fetch: f });
    expect(out).toEqual(ok);
    const url = String(f.mock.calls[0]![0]);
    expect(url).toBe("http://x/api/restaurants?cuisines=italian&priceMin=2&minGrade=A");
  });

  it("passes the abort signal through", async () => {
    const f = json(ok);
    const ac = new AbortController();
    await fetchRestaurants("", ac.signal, { baseUrl: "http://x/api", fetch: f });
    expect((f.mock.calls[0]![1] as RequestInit).signal).toBeInstanceOf(AbortSignal);
  });

  it("throws ApiError on a non-2xx status", async () => {
    const f = json({ error: "internal" }, 500);
    await expect(fetchRestaurants("", undefined, { baseUrl: "http://x/api", fetch: f })).rejects.toMatchObject({
      name: "ApiError",
      status: 500,
    });
  });

  it("throws ApiError on an unexpected body", async () => {
    const f = json({ hello: "world" });
    await expect(fetchRestaurants("", undefined, { baseUrl: "http://x/api", fetch: f })).rejects.toBeInstanceOf(ApiError);
    const g = json(null);
    await expect(fetchRestaurants("", undefined, { baseUrl: "http://x/api", fetch: g })).rejects.toBeInstanceOf(ApiError);
  });
});

describe("fetchRestaurant", () => {
  const detail = {
    item: { establishment: { id: "e1", name: "X" }, health: { count: 0 }, google: null, yelp: null },
    inspections: [],
    sourceUrl: "https://example.test/dph",
  };

  it("requests /api/restaurants/<id> with the id URL-encoded and returns the body", async () => {
    const f = json(detail);
    const out = await fetchRestaurant("a b/c", undefined, { baseUrl: "http://x/api", fetch: f });
    expect(out).toEqual(detail);
    expect(String(f.mock.calls[0]![0])).toBe("http://x/api/restaurants/a%20b%2Fc");
  });

  it("throws ApiError with status 404 for not_found and 500 for server errors", async () => {
    await expect(fetchRestaurant("x", undefined, { baseUrl: "http://x/api", fetch: json({ error: "not_found" }, 404) })).rejects.toMatchObject({ name: "ApiError", status: 404 });
    await expect(fetchRestaurant("x", undefined, { baseUrl: "http://x/api", fetch: json({ error: "internal" }, 500) })).rejects.toMatchObject({ status: 500 });
  });

  it("throws ApiError on an unexpected body", async () => {
    for (const body of [{ hello: 1 }, null, { ...detail, inspections: "no" }, { ...detail, sourceUrl: 3 }, { ...detail, item: null }]) {
      await expect(fetchRestaurant("x", undefined, { baseUrl: "http://x/api", fetch: json(body) })).rejects.toBeInstanceOf(ApiError);
    }
  });
});

describe("fetchPick", () => {
  const view = { establishment: { id: "e1", name: "X" }, health: { count: 0 }, google: null, yelp: null };
  it("sends the canonical query including exclude to /api/restaurants/pick", async () => {
    const f = json({ item: view, searchedAll: false });
    const out = await fetchPick("areas=cobb&exclude=a%2Cb", undefined, { baseUrl: "http://x/api", fetch: f });
    expect(out.item).toEqual(view);
    expect(String(f.mock.calls[0]![0])).toBe("http://x/api/restaurants/pick?areas=cobb&exclude=a%2Cb");
  });
  it("accepts a null item and rejects other shapes and statuses", async () => {
    expect(await fetchPick("", undefined, { baseUrl: "http://x/api", fetch: json({ item: null, searchedAll: true }) })).toEqual({ item: null, searchedAll: true });
    for (const body of [{ item: 3, searchedAll: false }, { item: null }, null, { searchedAll: true }]) {
      await expect(fetchPick("", undefined, { baseUrl: "http://x/api", fetch: json(body) })).rejects.toBeInstanceOf(ApiError);
    }
    await expect(fetchPick("", undefined, { baseUrl: "http://x/api", fetch: json({ error: "internal" }, 500) })).rejects.toMatchObject({ status: 500 });
  });
});

describe("fetchRestaurantsByIds", () => {
  const v = (id: string) => ({ establishment: { id }, health: {}, google: null, yelp: null });
  it("chunks at the API cap and keeps request order across chunks", async () => {
    const ids = Array.from({ length: BY_IDS_MAX + 2 }, (_, i) => `id-${i}`);
    const f = vi.fn<typeof fetch>(async (input) => {
      const requested = new URL(String(input)).searchParams.get("ids")!.split(",");
      return new Response(JSON.stringify({ items: requested.map(v) }), { headers: { "content-type": "application/json" } });
    });
    const out = await fetchRestaurantsByIds(ids, undefined, { baseUrl: "http://x/api", fetch: f });
    expect(f).toHaveBeenCalledTimes(2);
    expect(out.map((o) => o.establishment.id)).toEqual(ids);
  });
  it("makes no request for no ids, and throws ApiError on bad status or body", async () => {
    const f = json({ items: [] });
    expect(await fetchRestaurantsByIds([], undefined, { baseUrl: "http://x/api", fetch: f })).toEqual([]);
    expect(f).not.toHaveBeenCalled();
    await expect(fetchRestaurantsByIds(["a"], undefined, { baseUrl: "http://x/api", fetch: json({ error: "invalid_query" }, 400) })).rejects.toMatchObject({ status: 400 });
    await expect(fetchRestaurantsByIds(["a"], undefined, { baseUrl: "http://x/api", fetch: json({ nope: 1 }) })).rejects.toBeInstanceOf(ApiError);
  });
});
