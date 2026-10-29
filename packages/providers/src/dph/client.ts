import type { Inspection } from "@askkevin/core";
import { parseEstablishmentList, parseInspections } from "./parse";
import {
  DphDisabledError,
  DphLayoutError,
  DphRequestError,
  type DphRecord,
  type DphSource,
  type DphSourceOptions,
} from "./types";

export const USER_AGENT = "AskKevin/0.1 (+mailto:contact@example.invalid)";
export const DEFAULT_BASE_URL = "https://ga.healthinspections.us/stateofgeorgia/API/index.cfm";
const MIN_DELAY_MS = 1000;
const BACKOFF_BASE_MS = 2000;
const PERMIT_TYPE = "Food Service";

const b64 = (s: string): string => btoa(s);

function defaultEnv(): Record<string, string | undefined> {
  return (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
}

/**
 * Client for the Georgia DPH inspection portal's own internal JSON endpoints
 * (see ./README.md). Polite by construction: descriptive User-Agent, one request at
 * a time, >= 1 s between requests, exponential backoff, bounded retries, kill switch.
 */
export function createDphSource(opts: DphSourceOptions): DphSource {
  const doFetch = opts.fetch ?? fetch;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = opts.now ?? Date.now;
  const env = opts.env ?? defaultEnv();
  const gap = Math.max(opts.delayMs, MIN_DELAY_MS);
  const maxRetries = opts.maxRetries ?? 3;
  const maxPages = opts.maxPages ?? 2000;
  const baseUrl = opts.baseUrl.replace(/\/+$/, "");

  let lastRequestAt: number | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  function assertEnabled(): void {
    if (env.DPH_INGEST_ENABLED?.trim().toLowerCase() === "false") throw new DphDisabledError();
  }

  async function paced(): Promise<void> {
    if (lastRequestAt !== null) {
      const wait = lastRequestAt + gap - now();
      if (wait > 0) await sleep(wait);
    }
    lastRequestAt = now();
  }

  async function getJsonOnce(url: string): Promise<unknown> {
    let lastStatus: number | null = null;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (attempt > 0) await sleep(BACKOFF_BASE_MS * 2 ** (attempt - 1));
      await paced();
      let res: Response;
      try {
        res = await doFetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } });
      } catch {
        lastStatus = null;
        continue;
      }
      if (res.status === 429 || res.status >= 500) {
        lastStatus = res.status;
        continue;
      }
      if (!res.ok) throw new DphRequestError(`DPH request failed with HTTP ${res.status}`, res.status);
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

  /** Serialises all requests (concurrency 1) and applies the kill switch before any network call. */
  function getJson(url: string): Promise<unknown> {
    assertEnabled();
    const run = queue.then(() => getJsonOnce(url));
    queue = run.catch(() => undefined);
    return run;
  }

  return {
    async listEstablishments(county: string): Promise<DphRecord[]> {
      assertEnabled();
      const filter = JSON.stringify({
        county: b64(county.toUpperCase()),
        permitType: b64(PERMIT_TYPE),
        keyword: b64(""),
      });
      const all: DphRecord[] = [];
      for (let page = 0; page < maxPages; page++) {
        const payload = await getJson(`${baseUrl}/search/${encodeURIComponent(filter)}/${page}`);
        const recs = parseEstablishmentList(payload, county);
        if (recs.length === 0) return all;
        all.push(...recs);
      }
      throw new DphLayoutError(`DPH pagination for ${county} did not terminate within ${maxPages} pages`);
    },

    async getInspections(dphId: string): Promise<Inspection[]> {
      const payload = await getJson(`${baseUrl}/inspectionsData/${encodeURIComponent(dphId)}`);
      return parseInspections(payload);
    },
  };
}
