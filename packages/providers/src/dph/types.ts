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
}

export interface DphSource {
  listEstablishments(county: string): Promise<DphRecord[]>;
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
  /** Safety cap on pages fetched per county listing. Default 2000. */
  maxPages?: number;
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
