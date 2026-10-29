import type { Inspection } from "@askkevin/core";

export interface DphRecord {
  /** Opaque portal facility id (base64 string exactly as the portal returns it). */
  dphId: string;
  name: string;
  /** Street line only (no city/state/zip). */
  address: string;
  city: string;
  county: string;
  /** Portal permit type, e.g. "Food Service". */
  type: string;
  /** ISO YYYY-MM-DD of the portal's "Last Inspection Date"; null if absent or unparseable. */
  lastInspectedOn: string | null;
}

export interface DphSource {
  /** One zero-based page (5 records); [] past the end. Throws DphLayoutError if page 0 is empty. */
  listEstablishmentsPage(county: string, page: number): Promise<DphRecord[]>;
  /**
   * Convenience crawl of every page, deduped by dphId (first wins). Ends on an empty page or a
   * page adding no new ids. Pages shift while a long crawl runs (the portal sorts by last
   * inspection date), so a completed crawl may miss records; re-crawl periodically.
   * Throws DphPageCapError (carrying `partial`) when `maxPages` (default 5000) is hit.
   */
  listEstablishments(
    county: string,
    opts?: { maxPages?: number; onPage?: (page: number, records: DphRecord[]) => void },
  ): Promise<DphRecord[]>;
  getInspections(dphId: string): Promise<Inspection[]>;
}

export interface DphSourceOptions {
  fetch?: typeof fetch;
  /** e.g. https://ga.healthinspections.us/stateofgeorgia/API/index.cfm */
  baseUrl: string;
  /** Delay between requests; values below 1000 ms are raised to 1000 ms. */
  delayMs: number;
  /** Injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  env?: Record<string, string | undefined>;
  /** Retries after the first attempt on 429/5xx/network errors. Default 3. */
  maxRetries?: number;
}

/** The portal's response did not have the expected shape (it probably changed). */
export class DphLayoutError extends Error {
  override name = "DphLayoutError";
}

/** Kill switch: DPH_INGEST_ENABLED=false. */
export class DphDisabledError extends Error {
  override name = "DphDisabledError";
  constructor() {
    super("DPH ingest is disabled (DPH_INGEST_ENABLED=false)");
  }
}

/** Request failed permanently (non-retryable status or retries exhausted). */
export class DphRequestError extends Error {
  override name = "DphRequestError";
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
  }
}

/** Caller passed an unsupported county or page. */
export class DphInputError extends Error {
  override name = "DphInputError";
}

/** Circuit breaker is open after repeated failed calls; no network call was made. */
export class DphCircuitOpenError extends Error {
  override name = "DphCircuitOpenError";
  constructor(readonly retryAt: number) {
    super("DPH circuit breaker is open after repeated failures");
  }
}

/** listEstablishments hit maxPages; `partial` holds the records gathered so far. */
export class DphPageCapError extends Error {
  override name = "DphPageCapError";
  constructor(
    readonly partial: DphRecord[],
    maxPages: number,
  ) {
    super(`DPH pagination did not finish within ${maxPages} pages`);
  }
}
