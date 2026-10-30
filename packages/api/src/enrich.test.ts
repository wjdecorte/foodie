import { describe, expect, it, vi } from "vitest";
import type { Establishment, Inspection, RatingInfo } from "@askkevin/core";
import {
  ProviderQuotaError,
  ProviderRequestError,
  ProviderSchemaError,
  ProviderTimeoutError,
  type RatingProvider,
} from "@askkevin/providers";
import { createMemoryBudget, type Budget } from "./budget";
import { createMemoryCache, RATING_CACHE_TTL_MS, UNAVAILABLE_CACHE_TTL_MS } from "./cache";
import { enrich, type EnrichDeps } from "./enrich";

const NOW = new Date("2026-10-29T12:00:00Z");
const UNAVAILABLE: RatingInfo = {
  provider: "google",
  rating: null,
  reviewCount: null,
  priceTier: null,
  cuisines: [],
  url: "",
  status: "unavailable",
};

function est(n: number, placeId: string | null = `p${n}`): Establishment {
  return {
    id: `e${n}`,
    dphId: `d${n}`,
    name: `Place ${n}`,
    address: `${n} Main St`,
    city: "Town",
    county: "County",
    area: null,
    lat: 1,
    lng: 2,
    googlePlaceId: placeId,
    yelpId: null,
    matchConfidence: null,
    coordsRefreshedAt: null,
  };
}
const insp: Inspection[] = [{ id: "i1", inspectedOn: "2026-09-01", score: 95 }];
const row = (n: number, placeId: string | null = `p${n}`) => ({
  establishment: est(n, placeId),
  inspections: insp,
});
const rows = (count: number) => Array.from({ length: count }, (_, i) => row(i));

function okInfo(id: string): RatingInfo {
  return { ...UNAVAILABLE, rating: 4.5, reviewCount: 10, url: `u/${id}`, status: "ok" };
}

function fakeGoogle(impl?: (ids: string[], call: number) => Map<string, RatingInfo>) {
  let call = 0;
  const fetchMany = vi.fn<RatingProvider["fetchMany"]>(async (ids) => {
    call += 1;
    if (impl) return impl(ids, call);
    return new Map(ids.map((id) => [id, okInfo(id)] as const));
  });
  return { provider: { fetchMany } as RatingProvider, fetchMany };
}

function deps(google: RatingProvider, extra: { budget?: Budget; cache?: ReturnType<typeof createMemoryCache> } = {}) {
  return {
    google,
    cache: extra.cache ?? createMemoryCache({ now: () => 0 }),
    budget: extra.budget ?? createMemoryBudget({ daily: { google: 100000 } }),
    now: NOW,
  };
}

function deepFreeze<T>(o: T): T {
  if (o && typeof o === "object") {
    Object.freeze(o);
    for (const v of Object.values(o)) deepFreeze(v);
  }
  return o;
}

describe("enrich", () => {
  it("returns [] with no calls for empty rows", async () => {
    const g = fakeGoogle();
    expect(await enrich([], deps(g.provider))).toEqual([]);
    expect(g.fetchMany).not.toHaveBeenCalled();
  });

  it("attaches google rating and health, yelp null, preserving order", async () => {
    const g = fakeGoogle();
    const out = await enrich([row(2), row(1), row(3)], deps(g.provider));
    expect(out.map((v) => v.establishment.id)).toEqual(["e2", "e1", "e3"]);
    expect(out[0]!.google).toEqual(okInfo("p2"));
    expect(out[0]!.yelp).toBeNull();
    expect(out[0]!.health.latestScore).toBe(95);
    expect(out[0]!.health.count).toBe(1);
  });

  it("computes health with the injected now", async () => {
    const g = fakeGoogle();
    const old = [{ establishment: est(1), inspections: [{ id: "x", inspectedOn: "2024-01-01", score: 90 }] }];
    const [stale] = await enrich(old, { ...deps(g.provider), now: NOW });
    const [fresh] = await enrich(old, { ...deps(g.provider), now: new Date("2024-02-01T00:00:00Z") });
    expect(fresh!.health.average).toBe(90);
    expect(stale!.health.average).toBeNull();
  });

  it("defaults now to the current date", async () => {
    const g = fakeGoogle();
    const d = deps(g.provider);
    const [v] = await enrich([row(1)], { google: d.google, cache: d.cache, budget: d.budget });
    expect(v!.health).toBeDefined();
  });

  it("does not mutate deep-frozen inputs", async () => {
    const g = fakeGoogle();
    const input: readonly ReturnType<typeof row>[] = deepFreeze(rows(3));
    const out = await enrich(input, deps(g.provider));
    expect(out).toHaveLength(3);
  });

  it("rows without googlePlaceId get google null and no provider call", async () => {
    const g = fakeGoogle();
    const out = await enrich([row(1, null), row(2, null)], deps(g.provider));
    expect(out.every((v) => v.google === null)).toBe(true);
    expect(g.fetchMany).not.toHaveBeenCalled();
  });

  it("fetches duplicate place ids once", async () => {
    const g = fakeGoogle();
    const out = await enrich([row(1, "same"), row(2, "same")], deps(g.provider));
    expect(g.fetchMany).toHaveBeenCalledTimes(1);
    expect(g.fetchMany.mock.calls[0]![0]).toEqual(["same"]);
    expect(out[0]!.google).toEqual(out[1]!.google);
  });

  it("chunks 45 uncached ids into 20/20/5", async () => {
    const g = fakeGoogle();
    await enrich(rows(45), deps(g.provider));
    const sizes = g.fetchMany.mock.calls.map((c) => c[0].length);
    expect(sizes).toEqual([20, 20, 5]);
    const ids = (a: number, b: number) => Array.from({ length: b - a }, (_, i) => `p${a + i}`);
    expect(g.fetchMany.mock.calls.map((c) => c[0])).toEqual([ids(0, 20), ids(20, 40), ids(40, 45)]);
  });

  it("passes the AbortSignal through", async () => {
    const g = fakeGoogle();
    const signal = new AbortController().signal as unknown as NonNullable<EnrichDeps["signal"]>;
    await enrich(rows(1), { ...deps(g.provider), signal });
    expect(g.fetchMany.mock.calls[0]![1]).toBe(signal);
  });

  describe("cache", () => {
    it("second call hits the cache with zero provider calls", async () => {
      const g = fakeGoogle();
      const d = deps(g.provider);
      await enrich(rows(3), d);
      g.fetchMany.mockClear();
      const out = await enrich(rows(3), d);
      expect(g.fetchMany).not.toHaveBeenCalled();
      expect(out[1]!.google).toEqual(okInfo("p1"));
    });

    it("refetches after the TTL elapses", async () => {
      let t = 0;
      const g = fakeGoogle();
      const d = deps(g.provider, { cache: createMemoryCache({ now: () => t }) });
      await enrich(rows(1), d);
      t = RATING_CACHE_TTL_MS - 1;
      await enrich(rows(1), d);
      expect(g.fetchMany).toHaveBeenCalledTimes(1);
      t = RATING_CACHE_TTL_MS;
      await enrich(rows(1), d);
      expect(g.fetchMany).toHaveBeenCalledTimes(2);
    });

    it("caches provider-reported unavailable only briefly", async () => {
      let t = 0;
      const g = fakeGoogle((ids) => new Map(ids.map((id) => [id, UNAVAILABLE] as const)));
      const d = deps(g.provider, { cache: createMemoryCache({ now: () => t }) });
      await enrich(rows(1), d);
      t = UNAVAILABLE_CACHE_TTL_MS - 1;
      await enrich(rows(1), d);
      expect(g.fetchMany).toHaveBeenCalledTimes(1);
      t = UNAVAILABLE_CACHE_TTL_MS;
      await enrich(rows(1), d);
      expect(g.fetchMany).toHaveBeenCalledTimes(2);
      expect(UNAVAILABLE_CACHE_TTL_MS).toBeLessThanOrEqual(5 * 60 * 1000);
    });

    it("does not cache thrown errors or budget denials", async () => {
      const g = fakeGoogle(() => {
        throw new Error("x");
      });
      const cache = createMemoryCache({ now: () => 0 });
      await enrich(rows(1), deps(g.provider, { cache }));
      await enrich(rows(1), deps(g.provider, { cache }));
      expect(g.fetchMany).toHaveBeenCalledTimes(2);
      const g2 = fakeGoogle();
      const cache2 = createMemoryCache({ now: () => 0 });
      await enrich(rows(1), deps(g2.provider, { cache: cache2, budget: createMemoryBudget({ daily: { google: 0 } }) }));
      await enrich(rows(1), deps(g2.provider, { cache: cache2 }));
      expect(g2.fetchMany).toHaveBeenCalledTimes(1);
    });

    it("returns copies so mutating results does not alter the cache", async () => {
      const g = fakeGoogle((ids) => new Map(ids.map((id) => [id, { ...okInfo(id), cuisines: ["thai"] }] as const)));
      const d = deps(g.provider);
      const [first] = await enrich(rows(1), d);
      first!.google!.cuisines.push("junk");
      first!.google!.rating = 1;
      const [second] = await enrich(rows(1), d);
      expect(second!.google!.cuisines).toEqual(["thai"]);
      expect(second!.google!.rating).toBe(4.5);
    });

    it("does not cache failures or missing ids", async () => {
      const g = fakeGoogle(() => new Map());
      const d = deps(g.provider);
      await enrich(rows(1), d);
      await enrich(rows(1), d);
      expect(g.fetchMany).toHaveBeenCalledTimes(2);
    });
  });

  describe("failures", () => {
    const errors: [string, () => Error][] = [
      ["timeout", () => new ProviderTimeoutError("t")],
      ["schema", () => new ProviderSchemaError("s", "issues")],
      ["request", () => new ProviderRequestError("r", 500)],
      ["unexpected", () => new Error("boom")],
    ];
    for (const [name, make] of errors) {
      it(`${name} error marks only that chunk unavailable; later chunks still run`, async () => {
        const g = fakeGoogle((ids, call) => {
          if (call === 1) throw make();
          return new Map(ids.map((id) => [id, okInfo(id)] as const));
        });
        const onError = vi.fn();
        const out = await enrich(rows(45), { ...deps(g.provider), onError });
        expect(g.fetchMany).toHaveBeenCalledTimes(3);
        expect(onError).toHaveBeenCalledTimes(1);
        expect(out[0]!.google).toEqual(UNAVAILABLE);
        expect(out[19]!.google).toEqual(UNAVAILABLE);
        expect(out[20]!.google).toEqual(okInfo("p20"));
        expect(out[44]!.google).toEqual(okInfo("p44"));
        expect(out[0]!.health.latestScore).toBe(95);
      });
    }

    it("quota error stops all remaining chunks", async () => {
      const g = fakeGoogle((ids, call) => {
        if (call === 2) throw new ProviderQuotaError("q", 429);
        return new Map(ids.map((id) => [id, okInfo(id)] as const));
      });
      const out = await enrich(rows(65), deps(g.provider));
      expect(g.fetchMany).toHaveBeenCalledTimes(2);
      expect(out[0]!.google).toEqual(okInfo("p0"));
      expect(out[20]!.google).toEqual(UNAVAILABLE);
      expect(out[64]!.google).toEqual(UNAVAILABLE);
    });

    it("ids missing from the returned Map are unavailable", async () => {
      const g = fakeGoogle((ids) => new Map([[ids[0]!, okInfo(ids[0]!)]]));
      const out = await enrich(rows(2), deps(g.provider));
      expect(out[0]!.google).toEqual(okInfo("p0"));
      expect(out[1]!.google).toEqual(UNAVAILABLE);
    });

    it("a throwing onError does not reject and still marks the chunk unavailable", async () => {
      const g = fakeGoogle((_ids, call) => {
        if (call === 1) throw new Error("x");
        return new Map(_ids.map((id) => [id, okInfo(id)] as const));
      });
      const out = await enrich(rows(25), {
        ...deps(g.provider),
        onError: () => {
          throw new Error("hook");
        },
      });
      expect(out[0]!.google).toEqual(UNAVAILABLE);
      expect(out[24]!.google).toEqual(okInfo("p24"));
    });

    it("a quota error with a throwing onError still stops later chunks", async () => {
      const g = fakeGoogle(() => {
        throw new ProviderQuotaError("q", 429);
      });
      const out = await enrich(rows(45), {
        ...deps(g.provider),
        onError: () => {
          throw new Error("hook");
        },
      });
      expect(g.fetchMany).toHaveBeenCalledTimes(1);
      expect(out.every((v) => v.google!.status === "unavailable")).toBe(true);
    });

    it("an already-aborted signal makes no calls and consumes no budget", async () => {
      const g = fakeGoogle();
      const budget = createMemoryBudget({ daily: { google: 100 } });
      const ac = new AbortController();
      ac.abort();
      const signal = ac.signal as unknown as NonNullable<EnrichDeps["signal"]>;
      const out = await enrich(rows(30), { ...deps(g.provider, { budget }), signal });
      expect(g.fetchMany).not.toHaveBeenCalled();
      expect(budget.remaining("google")).toBe(100);
      expect(out.every((v) => v.google!.status === "unavailable")).toBe(true);
    });

    it("abort between chunks stops the remaining chunks", async () => {
      const ac = new AbortController();
      const signal = ac.signal as unknown as NonNullable<EnrichDeps["signal"]>;
      const g = fakeGoogle((ids) => {
        ac.abort();
        return new Map(ids.map((id) => [id, okInfo(id)] as const));
      });
      const budget = createMemoryBudget({ daily: { google: 100 } });
      const out = await enrich(rows(45), { ...deps(g.provider, { budget }), signal });
      expect(g.fetchMany).toHaveBeenCalledTimes(1);
      expect(budget.remaining("google")).toBe(80);
      expect(out[0]!.google!.status).toBe("ok");
      expect(out[20]!.google).toEqual(UNAVAILABLE);
    });

    it("default onError is a no-op and never rethrows", async () => {
      const g = fakeGoogle(() => {
        throw new Error("x");
      });
      const out = await enrich(rows(1), deps(g.provider));
      expect(out[0]!.google).toEqual(UNAVAILABLE);
    });
  });

  describe("budget", () => {
    it("exhausted budget skips the provider and marks ids unavailable", async () => {
      const g = fakeGoogle();
      const budget = createMemoryBudget({ daily: { google: 0 } });
      const out = await enrich(rows(3), deps(g.provider, { budget }));
      expect(g.fetchMany).not.toHaveBeenCalled();
      expect(out.every((v) => v.google!.status === "unavailable")).toBe(true);
    });

    it("consumes per chunk, so a partial budget serves earlier chunks", async () => {
      const g = fakeGoogle();
      const budget = createMemoryBudget({ daily: { google: 25 } });
      const out = await enrich(rows(45), deps(g.provider, { budget }));
      expect(g.fetchMany.mock.calls.map((c) => c[0].length)).toEqual([20, 5]);
      expect(out[0]!.google!.status).toBe("ok");
      expect(out[20]!.google).toEqual(UNAVAILABLE);
      expect(out[40]!.google!.status).toBe("ok");
      expect(budget.remaining("google")).toBe(0);
    });

    it("cache hits do not consume budget", async () => {
      const g = fakeGoogle();
      const budget = createMemoryBudget({ daily: { google: 3 } });
      const d = deps(g.provider, { budget });
      await enrich(rows(3), d);
      const out = await enrich(rows(3), d);
      expect(out[0]!.google!.status).toBe("ok");
      expect(budget.remaining("google")).toBe(0);
    });
  });
});
