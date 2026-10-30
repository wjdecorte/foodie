import { describe, expect, it, vi } from "vitest";
import { ApiError, fetchRestaurants } from "./api-client";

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
