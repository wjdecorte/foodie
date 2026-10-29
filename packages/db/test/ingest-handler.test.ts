import { afterEach, describe, expect, it, vi } from "vitest";
import { createIngestHandler } from "../src/ingest-handler.ts";

const result = { upserted: 3, skipped: 1, failedCounties: [], done: true, pagesFetched: 2 };
const req = (auth?: string) => new Request("http://x/api/cron/ingest", { headers: auth ? { authorization: auth } : {} });

afterEach(() => vi.restoreAllMocks());

describe("createIngestHandler", () => {
  it("401 with no header, wrong secret, wrong scheme; run not called", async () => {
    const run = vi.fn(async () => result);
    const h = createIngestHandler({ run, cronSecret: "s3cret" });
    for (const a of [undefined, "Bearer nope", "Bearer s3cret-longer", "s3cret", "Basic s3cret", "Bearer "]) {
      expect((await h(req(a))).status).toBe(401);
    }
    expect(run).not.toHaveBeenCalled();
  });

  it.each([undefined, ""])("401 (never open) when cronSecret is %j", async (secret) => {
    const run = vi.fn(async () => result);
    const h = createIngestHandler({ run, cronSecret: secret });
    expect((await h(req("Bearer "))).status).toBe(401);
    expect((await h(req("Bearer undefined"))).status).toBe(401);
    expect((await h(req())).status).toBe(401);
    expect(run).not.toHaveBeenCalled();
  });

  it("200 JSON with the right secret", async () => {
    const h = createIngestHandler({ run: async () => result, cronSecret: "s3cret" });
    const res = await h(req("Bearer s3cret"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(result);
  });

  it("500 with a sanitized body when run throws, logging only the message", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const h = createIngestHandler({
      run: async () => {
        throw new Error("connection to postgres://u:pw@host failed\n at stack");
      },
      cronSecret: "s3cret",
    });
    const res = await h(req("Bearer s3cret"));
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: "Ingest failed" });
    expect(text).not.toMatch(/postgres|stack/);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]![0]).toBe("ingest failed");
    expect(String(spy.mock.calls[0]![1])).toContain("connection to postgres");
    expect(spy.mock.calls[0]).toHaveLength(2); // message only, no error object / stack
  });

  it("logs non-Error throws as strings", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const h = createIngestHandler({ run: () => Promise.reject("weird"), cronSecret: "s" });
    expect((await h(req("Bearer s"))).status).toBe(500);
    expect(spy).toHaveBeenCalledWith("ingest failed", "weird");
  });
});
