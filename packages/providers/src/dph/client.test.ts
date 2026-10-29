import { describe, expect, it, vi } from "vitest";
import { createDphSource, DEFAULT_BASE_URL, USER_AGENT } from "./client";
import { DphDisabledError, DphLayoutError, DphRequestError } from "./types";
import p0 from "../../test/fixtures/dph/list-cherokee-p0.json";
import p1 from "../../test/fixtures/dph/list-cherokee-p1.json";
import p2 from "../../test/fixtures/dph/list-cherokee-p2.json";
import empty from "../../test/fixtures/dph/list-empty.json";
import several from "../../test/fixtures/dph/detail-several.json";
import none from "../../test/fixtures/dph/detail-none.json";
import changed from "../../test/fixtures/dph/changed-shape.json";

const BASE = "https://example.test/API/index.cfm";

type Res = Awaited<ReturnType<typeof fetch>>;
const res = (body: string, status: number, headers?: Record<string, string>): Res =>
  new Response(body, { status, ...(headers ? { headers } : {}) }) as unknown as Res;
type Responder = (url: string, init: RequestInit | undefined, n: number) => Res | Promise<Res>;

function harness(respond: Responder, extra: Record<string, unknown> = {}) {
  let clock = 1_000_000;
  const sleeps: number[] = [];
  const calls: { url: string; init: RequestInit | undefined; at: number }[] = [];
  const fakeFetch = (async (input: unknown, init?: RequestInit) => {
    calls.push({ url: String(input), init, at: clock });
    return respond(String(input), init, calls.length - 1);
  }) as typeof fetch;
  const source = createDphSource({
    fetch: fakeFetch,
    baseUrl: BASE,
    delayMs: 1000,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    now: () => clock,
    env: {},
    ...extra,
  });
  return { source, calls, sleeps };
}
const json = (body: unknown, status = 200) => res(JSON.stringify(body), status, { "content-type": "application/json" });
const html500 = () => res("<html>500</html>", 500);

describe("listEstablishments", () => {
  it("assembles pages until an empty page and filters by county + permit type", async () => {
    const pages = [p0, p1, p2, empty];
    const { source, calls } = harness((_u, _i, n) => json(pages[n]));
    const recs = await source.listEstablishments("Cherokee");
    expect(recs).toHaveLength(15);
    expect(new Set(recs.map((r) => r.dphId)).size).toBe(15);
    expect(recs.every((r) => r.county === "Cherokee")).toBe(true);
    expect(calls).toHaveLength(4);
    expect(calls.map((c) => c.url.split("/").pop())).toEqual(["0", "1", "2", "3"]);
    const q = JSON.parse(decodeURIComponent(calls[0]!.url.split("/search/")[1]!.split("/")[0]!)) as Record<string, string>;
    expect(atob(q.county!)).toBe("CHEROKEE");
    expect(atob(q.permitType!)).toBe("Food Service");
    expect(atob(q.keyword!)).toBe("");
  });

  it("stops if pagination never terminates", async () => {
    const { source } = harness(() => json(p0), { maxPages: 3 });
    await expect(source.listEstablishments("Cherokee")).rejects.toBeInstanceOf(DphLayoutError);
  });

  it("changed shape -> DphLayoutError", async () => {
    const { source } = harness(() => json(changed));
    await expect(source.listEstablishments("Cherokee")).rejects.toBeInstanceOf(DphLayoutError);
  });

  it("non-JSON 200 -> DphLayoutError", async () => {
    const { source } = harness(() => res("<html>hi</html>", 200));
    await expect(source.listEstablishments("Cherokee")).rejects.toBeInstanceOf(DphLayoutError);
  });
});

describe("getInspections", () => {
  it("fetches and parses by id", async () => {
    const { source, calls } = harness(() => json(several));
    const r = await source.getInspections("ODc1ODAz");
    expect(r).toHaveLength(6);
    expect(calls[0]!.url).toBe(`${BASE}/inspectionsData/ODc1ODAz`);
  });

  it("encodes ids with base64 padding/slashes", async () => {
    const { source, calls } = harness(() => json(none));
    expect(await source.getInspections("MjgxNzk2OQ==")).toEqual([]);
    expect(calls[0]!.url).toBe(`${BASE}/inspectionsData/MjgxNzk2OQ%3D%3D`);
  });
});

describe("politeness", () => {
  it("sends the descriptive User-Agent", async () => {
    const { source, calls } = harness(() => json(none));
    await source.getInspections("a");
    const h = new Headers(calls[0]!.init?.headers);
    expect(h.get("user-agent")).toBe(USER_AGENT);
    expect(USER_AGENT).toContain("mailto:");
  });

  it("waits at least 1000ms between requests, even if a lower delay is configured", async () => {
    const { source, calls } = harness(() => json(none), { delayMs: 10 });
    await source.getInspections("a");
    await source.getInspections("b");
    await source.getInspections("c");
    expect(calls[1]!.at - calls[0]!.at).toBeGreaterThanOrEqual(1000);
    expect(calls[2]!.at - calls[1]!.at).toBeGreaterThanOrEqual(1000);
  });

  it("honours a larger configured delay", async () => {
    const { source, calls } = harness(() => json(none), { delayMs: 2500 });
    await source.getInspections("a");
    await source.getInspections("b");
    expect(calls[1]!.at - calls[0]!.at).toBe(2500);
  });

  it("runs requests one at a time", async () => {
    let inflight = 0;
    let max = 0;
    const { source } = harness(async () => {
      inflight++;
      max = Math.max(max, inflight);
      await Promise.resolve();
      inflight--;
      return json(none);
    });
    await Promise.all([source.getInspections("a"), source.getInspections("b"), source.getInspections("c")]);
    expect(max).toBe(1);
  });

  it("retries 429 and 5xx with exponential backoff, then succeeds", async () => {
    const seq = [429, 500, 200];
    const { source, calls, sleeps } = harness((_u, _i, n) =>
      seq[n] === 200 ? json(none) : res("x", seq[n]!),
    );
    expect(await source.getInspections("a")).toEqual([]);
    expect(calls).toHaveLength(3);
    const backoffs = sleeps.filter((s) => s >= 2000);
    expect(backoffs[1]!).toBeGreaterThan(backoffs[0]!);
  });

  it("retries network errors", async () => {
    let n = 0;
    const { source, calls } = harness(() => {
      if (n++ === 0) throw new TypeError("network down");
      return json(none);
    });
    expect(await source.getInspections("a")).toEqual([]);
    expect(calls).toHaveLength(2);
  });

  it("gives up after the retry cap with a typed error", async () => {
    const { source, calls } = harness(html500, { maxRetries: 2 });
    const err = await source.getInspections("a").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DphRequestError);
    expect((err as DphRequestError).status).toBe(500);
    expect(calls).toHaveLength(3);
  });

  it("gives up with a typed error after repeated network errors", async () => {
    const { source } = harness(() => { throw new TypeError("down"); }, { maxRetries: 1 });
    const err = await source.getInspections("a").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DphRequestError);
    expect((err as DphRequestError).status).toBeNull();
  });

  it("does not retry other 4xx (e.g. 403)", async () => {
    const { source, calls } = harness(() => res("no", 403));
    await expect(source.getInspections("a")).rejects.toBeInstanceOf(DphRequestError);
    expect(calls).toHaveLength(1);
  });
});

describe("kill switch", () => {
  it("DPH_INGEST_ENABLED=false throws before any network call", async () => {
    const { source, calls } = harness(() => json(none), { env: { DPH_INGEST_ENABLED: "false" } });
    await expect(source.listEstablishments("Cobb")).rejects.toBeInstanceOf(DphDisabledError);
    await expect(source.getInspections("a")).rejects.toBeInstanceOf(DphDisabledError);
    expect(calls).toHaveLength(0);
  });
});

describe("defaults", () => {
  it("uses real timers, Date.now and process.env when not injected", async () => {
    vi.useFakeTimers();
    try {
      const fakeFetch = (async () => json(none)) as typeof fetch;
      const source = createDphSource({ fetch: fakeFetch, baseUrl: `${BASE}/`, delayMs: 0 });
      const first = source.getInspections("a");
      await vi.advanceTimersByTimeAsync(0);
      expect(await first).toEqual([]);
      const second = source.getInspections("b");
      await vi.advanceTimersByTimeAsync(1000);
      expect(await second).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("falls back to global fetch", () => {
    expect(createDphSource({ baseUrl: BASE, delayMs: 1000 })).toBeDefined();
  });

  it("DEFAULT_BASE_URL points at the Georgia portal", () => {
    expect(DEFAULT_BASE_URL).toBe("https://ga.healthinspections.us/stateofgeorgia/API/index.cfm");
  });

  it("kill switch is read from process.env at call time", async () => {
    const proc = (globalThis as { process: { env: Record<string, string | undefined> } }).process;
    const prev = proc.env.DPH_INGEST_ENABLED;
    proc.env.DPH_INGEST_ENABLED = "false";
    try {
      const fakeFetch = (async () => json(none)) as typeof fetch;
      const source = createDphSource({ fetch: fakeFetch, baseUrl: BASE, delayMs: 1000 });
      await expect(source.getInspections("a")).rejects.toBeInstanceOf(DphDisabledError);
    } finally {
      if (prev === undefined) delete proc.env.DPH_INGEST_ENABLED;
      else proc.env.DPH_INGEST_ENABLED = prev;
    }
  });
});
