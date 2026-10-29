import { timingSafeEqual } from "node:crypto";
import type { RunIngestResult } from "./ingest.ts";

export interface IngestHandlerDeps {
  run: () => Promise<RunIngestResult>;
  cronSecret: string | undefined;
}

function bearerMatches(header: string | null, secret: string): boolean {
  if (!header?.startsWith("Bearer ")) return false;
  const given = Buffer.from(header.slice("Bearer ".length));
  const want = Buffer.from(secret);
  // timingSafeEqual needs equal lengths; the length itself is not secret enough to matter here.
  return given.length === want.length && timingSafeEqual(given, want);
}

/** Cron endpoint logic: bearer-protected (closed when no secret is configured). */
export function createIngestHandler(deps: IngestHandlerDeps): (req: Request) => Promise<Response> {
  return async (req) => {
    if (!deps.cronSecret || !bearerMatches(req.headers.get("authorization"), deps.cronSecret)) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    try {
      return Response.json(await deps.run());
    } catch (err) {
      console.error("ingest failed", err instanceof Error ? err.message : String(err));
      return Response.json({ error: "Ingest failed" }, { status: 500 });
    }
  };
}
