import type { RatingInfo } from "@askkevin/core";

export interface RatingProvider {
  fetchMany(ids: string[], signal?: AbortSignal): Promise<Map<string, RatingInfo>>;
}

export interface MatchCandidate {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  types: string[];
  primaryType: string | null;
  businessStatus: string | null;
}

export interface MatchProvider {
  search(q: { name: string; address: string; lat?: number; lng?: number }): Promise<MatchCandidate[]>;
}

export interface GoogleOptions {
  apiKey: string;
  fetch?: typeof fetch;
  baseUrl?: string;
  /** Per-request timeout; default 3000. */
  timeoutMs?: number;
  /** Max in-flight detail requests in fetchMany; default 5. */
  concurrency?: number;
}
