import { describe, expect, it, vi } from "vitest";
import { createDphSource, DEFAULT_BASE_URL, USER_AGENT } from "./client";
import {
  DphCircuitOpenError,
  DphDisabledError,
  DphInputError,
  DphLayoutError,
  DphPageCapError,
  DphRequestError,
  type DphRecord,
} from "./types";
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
  return { source, calls, sleeps, tick: (ms: number) => void (clock += ms), now: () => clock };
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

  it("page 0 empty -> DphLayoutError (never a silent [])", async () => {
    const { source } = harness(() => json(empty));
    await expect(source.listEstablishments("Cherokee")).rejects.toBeInstanceOf(DphLayoutError);
    await expect(source.listEstablishmentsPage("Cherokee", 0)).rejects.toBeInstanceOf(DphLayoutError);
  });

  it("listEstablishmentsPage returns one page, [] past the end", async () => {
    const { source, calls } = harness((u) => json(u.endsWith("/9999") ? empty : p1));
    expect(await source.listEstablishmentsPage("cherokee", 1)).toHaveLength(5);
    expect(await source.listEstablishmentsPage("Cherokee", 9999)).toEqual([]);
    expect(calls).toHaveLength(2);
  });

  it("a portal that keeps returning the same page terminates after page 1", async () => {
    const { source, calls } = harness(() => json(p0));
    const recs = await source.listEstablishments("Cherokee");
    expect(recs).toHaveLength(5);
    expect(calls).toHaveLength(2);
  });

  it("dedupes shift-induced duplicates across pages (first wins)", async () => {
    const shifted = [p0[4], ...p1.slice(0, 4)]; // last of page 0 slid onto page 1
    const pages = [p0, shifted, empty];
    const { source } = harness((_u, _i, n) => json(pages[n]));
    const recs = await source.listEstablishments("Cherokee");
    expect(recs).toHaveLength(9);
    expect(new Set(recs.map((r) => r.dphId)).size).toBe(9);
  });

  it("cap error carries the partial records; onPage is called per page", async () => {
    const mk = (n: number) => p0.map((r, i) => ({ ...r, id: `id-${n}-${i}` }));
    const { source, calls } = harness((_u, _i, n) => json(mk(n)));
    const seen: number[] = [];
    const err = await source
      .listEstablishments("Cherokee", { maxPages: 3, onPage: (p) => seen.push(p) })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DphPageCapError);
    expect((err as DphPageCapError).partial).toHaveLength(15);
    expect(seen).toEqual([0, 1, 2]);
    expect(calls).toHaveLength(3);
  });

  it("onPage receives the records of each page", async () => {
    const pages = [p0, empty];
    const { source } = harness((_u, _i, n) => json(pages[n]));
    const got: DphRecord[][] = [];
    await source.listEstablishments("Cherokee", { onPage: (_p, r) => got.push(r) });
    expect(got.map((r) => r.length)).toEqual([5, 0]);
  });

  it("rejects unknown counties and bad pages before any network call", async () => {
    const { source, calls } = harness(() => json(p0));
    await expect(source.listEstablishments("Gwinnett")).rejects.toBeInstanceOf(DphInputError);
    await expect(source.listEstablishments("Fülton")).rejects.toBeInstanceOf(DphInputError);
    await expect(source.listEstablishmentsPage("Cobb", -1)).rejects.toBeInstanceOf(DphInputError);
    expect(calls).toHaveLength(0);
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

  it("url-encodes base64 padding in ids", async () => {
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
    expect(sleeps).toEqual([2000, 4000]);
  });

  it("delay holds across pages and retries", async () => {
    const seq = [200, 500, 200, 200];
    const pages = [p0, null, p1, empty];
    const { source, calls } = harness((_u, _i, n) => (seq[n] === 200 ? json(pages[n]) : res("x", 500)));
    await source.listEstablishments("Cherokee");
    for (let i = 1; i < calls.length; i++) expect(calls[i]!.at - calls[i - 1]!.at).toBeGreaterThanOrEqual(1000);
  });

  it("measures pacing from request completion to next start", async () => {
    const h = harness(() => {
      h.tick(400);
      return json(none);
    });
    await h.source.getInspections("a");
    await h.source.getInspections("b");
    expect(h.calls[1]!.at - h.calls[0]!.at).toBe(1400);
  });

  it("honours Retry-After seconds, HTTP-date and the 60 s cap, using the larger of it and backoff", async () => {
    const h = harness(
      (_u, _i, n) => {
        const values = ["10", new Date(h.now() + 7000).toUTCString(), "9999", "1"];
        return n < values.length ? res("x", n === 3 ? 503 : 429, { "retry-after": values[n]! }) : json(none);
      },
      { maxRetries: 4 },
    );
    await h.source.getInspections("a");
    expect(h.sleeps).toEqual([10_000, 7000, 60_000, 16_000]);
  });

  it("sends an abort signal (timeout) and treats it as retryable", async () => {
    let n = 0;
    const { source, calls } = harness((_u, init) => {
      expect(init?.signal).toBeDefined();
      if (n++ === 0) throw new DOMException("timed out", "TimeoutError");
      return json(none);
    });
    await source.getInspections("a");
    expect(calls).toHaveLength(2);
  });

  it("cancels response bodies of retried and failed responses", async () => {
    const cancel = vi.fn(async () => {});
    const bad = (status: number) => ({ status, ok: false, headers: new Headers(), body: { cancel } }) as unknown as Res;
    const seq = [bad(500), bad(403)];
    const { source } = harness((_u, _i, n) => seq[n]!);
    await expect(source.getInspections("a")).rejects.toBeInstanceOf(DphRequestError);
    expect(cancel).toHaveBeenCalledTimes(2);
  });

  it("opens the circuit after 5 consecutive exhausted calls, half-opens after 5 minutes, resets on success", async () => {
    let ok = false;
    const h = harness(() => (ok ? json(none) : res("x", 500)), { maxRetries: 0 });
    for (let i = 0; i < 5; i++) await expect(h.source.getInspections("a")).rejects.toBeInstanceOf(DphRequestError);
    const before = h.calls.length;
    await expect(h.source.getInspections("a")).rejects.toBeInstanceOf(DphCircuitOpenError);
    expect(h.calls).toHaveLength(before);
    h.tick(5 * 60_000 + 1);
    await expect(h.source.getInspections("a")).rejects.toBeInstanceOf(DphRequestError); // half-open probe fails
    await expect(h.source.getInspections("a")).rejects.toBeInstanceOf(DphCircuitOpenError);
    h.tick(5 * 60_000 + 1);
    ok = true;
    expect(await h.source.getInspections("a")).toEqual([]);
    ok = false;
    for (let i = 0; i < 4; i++) await expect(h.source.getInspections("a")).rejects.toBeInstanceOf(DphRequestError);
    await expect(h.source.getInspections("a")).rejects.toBeInstanceOf(DphRequestError); // 5th, counter was reset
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

  it.each(["FALSE", "0", "off", " Off "])("treats %j as disabled", async (v) => {
    const { source, calls } = harness(() => json(none), { env: { DPH_INGEST_ENABLED: v } });
    await expect(source.getInspections("a")).rejects.toBeInstanceOf(DphDisabledError);
    expect(calls).toHaveLength(0);
  });

  it("is re-checked at execution time, including during retry backoff", async () => {
    const env: Record<string, string | undefined> = {};
    const { source, calls } = harness(() => {
      env.DPH_INGEST_ENABLED = "off";
      return res("x", 500);
    }, { env });
    await expect(source.getInspections("a")).rejects.toBeInstanceOf(DphDisabledError);
    expect(calls).toHaveLength(1);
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
