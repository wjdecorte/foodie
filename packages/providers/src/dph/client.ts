import type { Inspection } from "@askkevin/core";
import { parseEstablishmentList, parseInspections } from "./parse";
import {
  DphCircuitOpenError,
  DphDisabledError,
  DphInputError,
  DphLayoutError,
  DphPageCapError,
  DphRequestError,
  type DphRecord,
  type DphSource,
  type DphSourceOptions,
} from "./types";

export const USER_AGENT = "AskKevin/0.1 (+mailto:contact@example.invalid)";
export const DEFAULT_BASE_URL = "https://ga.healthinspections.us/stateofgeorgia/API/index.cfm";
export const COUNTIES = ["Cherokee", "Forsyth", "Cobb", "Fulton", "DeKalb"] as const;
const MIN_DELAY_MS = 1000;
const BACKOFF_BASE_MS = 2000;
const RETRY_AFTER_CAP_MS = 60_000;
const REQUEST_TIMEOUT_MS = 30_000;
const CIRCUIT_THRESHOLD = 5;
const CIRCUIT_OPEN_MS = 5 * 60_000;
const DEFAULT_MAX_PAGES = 5000;
const PERMIT_TYPE = "Food Service";
const OFF_VALUES = new Set(["false", "0", "off"]);

const b64 = (s: string): string => btoa(s);

function defaultEnv(): Record<string, string | undefined> {
  return (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
}

function canonicalCounty(county: string): string {
  const hit = COUNTIES.find((c) => c.toLowerCase() === county.trim().toLowerCase());
  if (!hit) throw new DphInputError(`Unsupported county "${county}" (expected one of ${COUNTIES.join(", ")})`);
  return hit;
}

/** Retry-After as milliseconds (seconds or HTTP-date), capped; 0 when absent/invalid. */
function retryAfterMs(header: string | null, nowMs: number): number {
  if (!header) return 0;
  const secs = Number(header);
  const ms = Number.isFinite(secs) ? secs * 1000 : Date.parse(header) - nowMs;
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.min(ms, RETRY_AFTER_CAP_MS);
}

async function discard(res: { body?: { cancel(): Promise<void> } | null }): Promise<void> {
  try {
    await res.body?.cancel();
  } catch {
    /* body already consumed or locked */
  }
}

/**
 * Client for the Georgia DPH inspection portal's own internal JSON endpoints
 * (see ./README.md). Polite by construction: descriptive User-Agent, one request at
 * a time, >= 1 s between requests (completion to next start), exponential backoff,
 * bounded retries, per-request timeout, circuit breaker and kill switch. Pacing state is
 * per instance: use one instance per process.
 */
export function createDphSource(opts: DphSourceOptions): DphSource {
  const doFetch = opts.fetch ?? fetch;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = opts.now ?? Date.now;
  const env = opts.env ?? defaultEnv();
  const gap = Math.max(opts.delayMs, MIN_DELAY_MS);
  const maxRetries = opts.maxRetries ?? 3;
  const baseUrl = opts.baseUrl.replace(/\/+$/, "");

  let lastCompletedAt: number | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  let consecutiveFailures = 0;
  let circuitOpenUntil = 0;

  function assertEnabled(): void {
    if (OFF_VALUES.has((env.DPH_INGEST_ENABLED ?? "").trim().toLowerCase())) throw new DphDisabledError();
  }

  async function paced(): Promise<void> {
    if (lastCompletedAt !== null) {
      const wait = lastCompletedAt + gap - now();
      if (wait > 0) await sleep(wait);
    }
  }

  async function getJsonOnce(url: string): Promise<unknown> {
    let lastStatus: number | null = null;
    let extraWait = 0;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (attempt > 0) await sleep(Math.max(BACKOFF_BASE_MS * 2 ** (attempt - 1), extraWait));
      extraWait = 0;
      assertEnabled();
      await paced();
      let res: Awaited<ReturnType<typeof fetch>>;
      try {
        res = await doFetch(url, {
          headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
      } catch {
        lastCompletedAt = now();
        lastStatus = null;
        continue;
      }
      lastCompletedAt = now();
      if (res.status === 429 || res.status >= 500) {
        lastStatus = res.status;
        if (res.status === 429 || res.status === 503) {
          extraWait = retryAfterMs(res.headers.get("retry-after"), now());
        }
        await discard(res);
        continue;
      }
      if (!res.ok) {
        await discard(res);
        throw new DphRequestError(`DPH request failed with HTTP ${res.status}`, res.status);
      }
      try {
        return (await res.json()) as unknown;
      } catch {
        throw new DphLayoutError("DPH response was not JSON");
      }
    }
    throw new DphRequestError(
      `DPH request failed after ${maxRetries + 1} attempts (last status ${lastStatus ?? "network error"})`,
      lastStatus,
    );
  }

  async function guarded(url: string): Promise<unknown> {
    if (now() < circuitOpenUntil) throw new DphCircuitOpenError(circuitOpenUntil);
    try {
      const out = await getJsonOnce(url);
      consecutiveFailures = 0;
      return out;
    } catch (e) {
      if (e instanceof DphRequestError && ++consecutiveFailures >= CIRCUIT_THRESHOLD) {
        circuitOpenUntil = now() + CIRCUIT_OPEN_MS; // half-opens after this; one more failure re-opens
      }
      throw e;
    }
  }

  /** Serialises all requests (concurrency 1) and applies the kill switch before any network call. */
  function getJson(url: string): Promise<unknown> {
    assertEnabled();
    const run = queue.then(() => guarded(url));
    queue = run.catch(() => undefined);
    return run;
  }

  async function listEstablishmentsPage(county: string, page: number): Promise<DphRecord[]> {
    const name = canonicalCounty(county);
    if (!Number.isInteger(page) || page < 0) throw new DphInputError(`Invalid page ${page}`);
    const filter = JSON.stringify({
      county: b64(name.toUpperCase()),
      permitType: b64(PERMIT_TYPE),
      keyword: b64(""),
    });
    const payload = await getJson(`${baseUrl}/search/${encodeURIComponent(filter)}/${page}`);
    const recs = parseEstablishmentList(payload, name);
    if (page === 0 && recs.length === 0) {
      throw new DphLayoutError(`DPH returned no establishments for ${name} (page 0); filter/encoding may have changed`);
    }
    return recs;
  }

  return {
    listEstablishmentsPage,

    async listEstablishments(county, o = {}) {
      const maxPages = o.maxPages ?? DEFAULT_MAX_PAGES;
      const seen = new Set<string>();
      const all: DphRecord[] = [];
      for (let page = 0; page < maxPages; page++) {
        const recs = await listEstablishmentsPage(county, page);
        o.onPage?.(page, recs);
        const fresh = recs.filter((r) => !seen.has(r.dphId) && seen.add(r.dphId));
        if (fresh.length === 0) return all; // empty page or a repeat: end of data
        all.push(...fresh);
      }
      throw new DphPageCapError(all, maxPages);
    },

    async getInspections(dphId: string): Promise<Inspection[]> {
      const payload = await getJson(`${baseUrl}/inspectionsData/${encodeURIComponent(dphId)}`);
      return parseInspections(payload);
    },
  };
}
