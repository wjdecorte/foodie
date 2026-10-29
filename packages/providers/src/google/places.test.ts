import { describe, expect, it } from "vitest";
import { createGoogle } from "./places";
import {
  ProviderConfigError,
  ProviderError,
  ProviderQuotaError,
  ProviderRequestError,
  ProviderSchemaError,
  ProviderTimeoutError,
} from "./errors";
import searchOk from "../../test/fixtures/google/search-ok.json";
import searchEmpty from "../../test/fixtures/google/search-empty.json";
import searchChanged from "../../test/fixtures/google/search-changed.json";
import detailsOk from "../../test/fixtures/google/details-ok.json";
import detailsNoRating from "../../test/fixtures/google/details-no-rating.json";
import detailsChanged from "../../test/fixtures/google/details-changed.json";
import quota403 from "../../test/fixtures/google/error-quota-403.json";
import forbidden403 from "../../test/fixtures/google/error-forbidden-403.json";
import notFound from "../../test/fixtures/google/error-404.json";
import lookupOk from "../../test/fixtures/google/lookup-ok.json";
import lookupSparse from "../../test/fixtures/google/lookup-sparse.json";
import lookupChanged from "../../test/fixtures/google/lookup-changed.json";

const KEY = "AIzaSy-TEST-KEY-do-not-leak";
const BASE = "https://places.test/v1";
type Res = Awaited<ReturnType<typeof fetch>>;
const mk = (body: string, status: number): Res => new Response(body, { status }) as unknown as Res;
const json = (body: unknown, status = 200): Res => mk(JSON.stringify(body), status);

interface Call {
  url: string;
  init: RequestInit;
}
function harness(respond: (url: string, init: RequestInit, n: number) => Res | Promise<Res>, extra = {}) {
  const calls: Call[] = [];
  const f = (async (input: unknown, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return respond(String(input), init ?? {}, calls.length - 1);
  }) as typeof fetch;
  const g = createGoogle({ apiKey: KEY, fetch: f, baseUrl: BASE, ...extra });
  return { g, calls };
}
const hdr = (c: Call, k: string) => (c.init.headers as Record<string, string>)[k];

describe("createGoogle config", () => {
  it("rejects an empty api key", () => {
    expect(() => createGoogle({ apiKey: "" })).toThrow(ProviderConfigError);
    expect(() => createGoogle({ apiKey: "   " })).toThrow(ProviderError);
  });
  it("defaults baseUrl and fetch", () => {
    expect(createGoogle({ apiKey: KEY })).toBeDefined();
  });
});

describe("search", () => {
  it("maps places to MatchCandidates with a location bias and exact headers", async () => {
    const { g, calls } = harness(() => json(searchOk));
    const out = await g.search({ name: "Luigi's", address: "123 Canton St", lat: 34.02, lng: -84.36 });
    expect(out).toHaveLength(2);
    expect(out[0]).toEqual({
      id: "ChIJN1t_tDeuEmsRUsoyG83frY4",
      name: "Luigi's Trattoria",
      address: "123 Canton St, Roswell, GA 30075, USA",
      lat: 34.0232,
      lng: -84.3616,
      types: ["italian_restaurant", "restaurant", "food", "point_of_interest", "establishment"],
      primaryType: "italian_restaurant",
      businessStatus: "OPERATIONAL",
    });
    expect(out[1]!.primaryType).toBeNull();
    expect(out[1]!.businessStatus).toBeNull();
    const c = calls[0]!;
    expect(c.url).toBe(`${BASE}/places:searchText`);
    expect(c.init.method).toBe("POST");
    expect(hdr(c, "X-Goog-FieldMask")).toBe(
      "places.id,places.displayName,places.formattedAddress,places.location,places.primaryType,places.types,places.businessStatus",
    );
    expect(hdr(c, "X-Goog-Api-Key")).toBe(KEY);
    const body = JSON.parse(c.init.body as string);
    expect(body).toEqual({
      textQuery: "Luigi's",
      locationBias: { circle: { center: { latitude: 34.02, longitude: -84.36 }, radius: 500 } },
      maxResultCount: 5,
    });
    expect(c.url).not.toContain(KEY);
  });

  it("omits locationBias and uses name+address without coordinates", async () => {
    const { g, calls } = harness(() => json(searchOk));
    await g.search({ name: "Luigi's", address: "123 Canton St" });
    const body = JSON.parse(calls[0]!.init.body as string);
    expect(body).toEqual({ textQuery: "Luigi's 123 Canton St", maxResultCount: 5 });
  });

  it("returns [] when no places", async () => {
    const { g } = harness(() => json(searchEmpty));
    expect(await g.search({ name: "x", address: "y" })).toEqual([]);
  });

  it("schema change -> ProviderSchemaError without the key", async () => {
    const { g } = harness(() => json(searchChanged));
    const e = await g.search({ name: "x", address: "y" }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ProviderSchemaError);
    expect(JSON.stringify(e) + (e as Error).message + (e as ProviderSchemaError).issues).not.toContain(KEY);
  });

  it("non-JSON body -> ProviderSchemaError", async () => {
    const { g } = harness(() => mk("<html>", 200));
    await expect(g.search({ name: "x", address: "y" })).rejects.toBeInstanceOf(ProviderSchemaError);
  });
});

describe("errors", () => {
  it("429 -> ProviderQuotaError", async () => {
    const { g } = harness(() => json({}, 429));
    await expect(g.fetchMany(["a"])).rejects.toBeInstanceOf(ProviderQuotaError);
  });
  it("403 with quota reason -> ProviderQuotaError", async () => {
    const { g } = harness(() => json(quota403, 403));
    await expect(g.fetchMany(["a"])).rejects.toBeInstanceOf(ProviderQuotaError);
  });
  it("plain 403 -> ProviderRequestError with status, no key", async () => {
    const { g } = harness(() => json(forbidden403, 403));
    const e = await g.fetchMany(["a"]).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ProviderRequestError);
    expect((e as ProviderRequestError).status).toBe(403);
    expect((e as Error).message).not.toContain(KEY);
  });
  it("403 with unparseable body -> ProviderRequestError", async () => {
    const { g } = harness(() => mk("nope", 403));
    await expect(g.fetchMany(["a"])).rejects.toBeInstanceOf(ProviderRequestError);
  });
  it("500 -> ProviderRequestError", async () => {
    const { g } = harness(() => json({}, 500));
    await expect(g.search({ name: "x", address: "y" })).rejects.toMatchObject({ status: 500 });
  });
  it("network failure -> ProviderRequestError (key not leaked)", async () => {
    const { g } = harness(() => {
      throw new Error(`connect failed https://x/?key=${KEY}`);
    });
    const e = await g.fetchMany(["a"]).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ProviderRequestError);
    expect((e as Error).message).not.toContain(KEY);
  });
  it("timeout -> ProviderTimeoutError", async () => {
    const { g } = harness(() => new Promise<Res>(() => {}), { timeoutMs: 20 });
    await expect(g.fetchMany(["a"])).rejects.toBeInstanceOf(ProviderTimeoutError);
  });
  it("caller abort -> ProviderTimeoutError", async () => {
    const ctrl = new AbortController();
    const { g } = harness(() => new Promise<Res>(() => {}), { timeoutMs: 5000 });
    const p = g.fetchMany(["a"], ctrl.signal as never);
    setTimeout(() => ctrl.abort(), 10);
    await expect(p).rejects.toBeInstanceOf(ProviderTimeoutError);
  });
  it("already-aborted signal -> ProviderTimeoutError with no request", async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    const { g, calls } = harness(() => json(detailsOk));
    await expect(g.fetchMany(["a"], ctrl.signal as never)).rejects.toBeInstanceOf(ProviderTimeoutError);
    expect(calls).toHaveLength(0);
  });
});

describe("fetchMany", () => {
  it("maps details to RatingInfo and sends header-only auth", async () => {
    const { g, calls } = harness(() => json(detailsOk));
    const out = await g.fetchMany(["ChIJN1t_tDeuEmsRUsoyG83frY4"]);
    expect(out.get("ChIJN1t_tDeuEmsRUsoyG83frY4")).toEqual({
      provider: "google",
      rating: 4.6,
      reviewCount: 1287,
      priceTier: 2,
      cuisines: ["italian"],
      url: "https://maps.google.com/?cid=1234567890",
      status: "ok",
    });
    const c = calls[0]!;
    expect(c.url).toBe(`${BASE}/places/ChIJN1t_tDeuEmsRUsoyG83frY4`);
    expect(c.init.method).toBe("GET");
    expect(hdr(c, "X-Goog-FieldMask")).toBe(
      "id,rating,userRatingCount,priceLevel,primaryType,types,googleMapsUri,businessStatus",
    );
    expect(hdr(c, "X-Goog-Api-Key")).toBe(KEY);
    expect(c.url).not.toContain(KEY);
  });

  it("missing rating -> rating null, still ok", async () => {
    const { g } = harness(() => json(detailsNoRating));
    const r = (await g.fetchMany(["p"])).get("p")!;
    expect(r.status).toBe("ok");
    expect(r.rating).toBeNull();
    expect(r.reviewCount).toBeNull();
    expect(r.priceTier).toBeNull();
    expect(r.url).toBe("https://maps.google.com/?cid=222");
  });

  it("missing types/uri tolerated", async () => {
    const { g } = harness(() => json({}));
    const r = (await g.fetchMany(["p"])).get("p")!;
    expect(r).toMatchObject({ status: "ok", url: "", cuisines: ["other"] });
  });

  it("404 -> unavailable for that id only", async () => {
    const { g } = harness((url) => (url.endsWith("/gone") ? json(notFound, 404) : json(detailsOk)));
    const out = await g.fetchMany(["good", "gone"]);
    expect(out.get("good")!.status).toBe("ok");
    expect(out.get("gone")).toEqual({
      provider: "google",
      rating: null,
      reviewCount: null,
      priceTier: null,
      cuisines: [],
      url: "",
      status: "unavailable",
    });
  });

  it("schema change -> ProviderSchemaError", async () => {
    const { g } = harness(() => json(detailsChanged));
    const e = await g.fetchMany(["p"]).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ProviderSchemaError);
    expect((e as Error).message + (e as ProviderSchemaError).issues).not.toContain(KEY);
  });

  it("de-duplicates ids", async () => {
    const { g, calls } = harness(() => json(detailsOk));
    const out = await g.fetchMany(["a", "a", "b", "a"]);
    expect(calls).toHaveLength(2);
    expect([...out.keys()].sort()).toEqual(["a", "b"]);
  });

  it("empty ids -> empty map, zero requests", async () => {
    const { g, calls } = harness(() => json(detailsOk));
    const out = await g.fetchMany([]);
    expect(out.size).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it("encodes ids in the path", async () => {
    const { g, calls } = harness(() => json(detailsOk));
    await g.fetchMany(["a/b c"]);
    expect(calls[0]!.url).toBe(`${BASE}/places/a%2Fb%20c`);
  });

  it("never exceeds the concurrency limit", async () => {
    let inFlight = 0;
    let max = 0;
    const { g, calls } = harness(async () => {
      inFlight++;
      max = Math.max(max, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return json(detailsOk);
    }, { concurrency: 2 });
    const ids = Array.from({ length: 9 }, (_, i) => `id${i}`);
    const out = await g.fetchMany(ids);
    expect(out.size).toBe(9);
    expect(calls).toHaveLength(9);
    expect(max).toBe(2);
  });

  it("stops starting new requests after a failure", async () => {
    const { g, calls } = harness(() => json({}, 500), { concurrency: 1 });
    await expect(g.fetchMany(["a", "b", "c"])).rejects.toBeInstanceOf(ProviderRequestError);
    expect(calls).toHaveLength(1);
  });

  it("CLOSED_PERMANENTLY still returns ok (no special flag)", async () => {
    const { g } = harness(() => json({ ...detailsOk, businessStatus: "CLOSED_PERMANENTLY" }));
    expect((await g.fetchMany(["p"])).get("p")!.status).toBe("ok");
  });
});

describe("lookup", () => {
  it("maps Place Details to a MatchCandidate with the lookup field mask", async () => {
    const { g, calls } = harness(() => json(lookupOk));
    const out = await g.lookup("ChIJN1t_tDeuEmsRUsoyG83frY4");
    expect(out).toEqual({
      id: "ChIJN1t_tDeuEmsRUsoyG83frY4",
      name: "Luigi's Trattoria",
      address: "123 Canton St, Roswell, GA 30075, USA",
      lat: 34.0232,
      lng: -84.3616,
      types: ["italian_restaurant", "restaurant", "food", "point_of_interest", "establishment"],
      primaryType: "italian_restaurant",
      businessStatus: "OPERATIONAL",
    });
    const c = calls[0]!;
    expect(c.url).toBe(`${BASE}/places/ChIJN1t_tDeuEmsRUsoyG83frY4`);
    expect(c.init.method).toBe("GET");
    expect(hdr(c, "X-Goog-FieldMask")).toBe("id,displayName,formattedAddress,location,types,primaryType,businessStatus");
    expect(hdr(c, "X-Goog-Api-Key")).toBe(KEY);
    expect(c.url).not.toContain(KEY);
  });

  it("tolerates missing optional fields", async () => {
    const { g } = harness(() => json(lookupSparse));
    expect(await g.lookup("p")).toEqual({
      id: "ChIJ_sparse_000000000",
      name: "Corner Spot",
      address: "",
      lat: 34.1,
      lng: -84.2,
      types: [],
      primaryType: null,
      businessStatus: null,
    });
  });

  it("falls back to the requested id when the response omits it", async () => {
    const { g } = harness(() => json({ displayName: { text: "X" }, location: { latitude: 1, longitude: 2 } }));
    expect((await g.lookup("asked-id"))!.id).toBe("asked-id");
  });

  it("404 -> null", async () => {
    const { g } = harness(() => json(notFound, 404));
    expect(await g.lookup("gone")).toBeNull();
  });

  it("encodes the id in the path", async () => {
    const { g, calls } = harness(() => json(lookupOk));
    await g.lookup("a/b c");
    expect(calls[0]!.url).toBe(`${BASE}/places/a%2Fb%20c`);
  });

  it("schema change -> ProviderSchemaError without the key", async () => {
    const { g } = harness(() => json(lookupChanged));
    const e = await g.lookup("p").catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ProviderSchemaError);
    expect((e as Error).message + (e as ProviderSchemaError).issues).not.toContain(KEY);
  });

  it("429 and quota 403 -> ProviderQuotaError", async () => {
    await expect(harness(() => json({}, 429)).g.lookup("p")).rejects.toBeInstanceOf(ProviderQuotaError);
    await expect(harness(() => json(quota403, 403)).g.lookup("p")).rejects.toBeInstanceOf(ProviderQuotaError);
  });

  it("other HTTP errors -> ProviderRequestError with status", async () => {
    await expect(harness(() => json(forbidden403, 403)).g.lookup("p")).rejects.toMatchObject({ status: 403 });
    await expect(harness(() => json({}, 500)).g.lookup("p")).rejects.toBeInstanceOf(ProviderRequestError);
  });

  it("network failure does not leak the key", async () => {
    const { g } = harness(() => {
      throw new Error(`boom ?key=${KEY}`);
    });
    const e = await g.lookup("p").catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ProviderRequestError);
    expect((e as Error).message).not.toContain(KEY);
  });

  it("timeout and caller abort -> ProviderTimeoutError", async () => {
    const t = harness(() => new Promise<Res>(() => {}), { timeoutMs: 20 });
    await expect(t.g.lookup("p")).rejects.toBeInstanceOf(ProviderTimeoutError);
    const ctrl = new AbortController();
    ctrl.abort();
    const { g, calls } = harness(() => json(lookupOk));
    await expect(g.lookup("p", ctrl.signal as never)).rejects.toBeInstanceOf(ProviderTimeoutError);
    expect(calls).toHaveLength(0);
  });
});
