import { createDb, createIngestHandler, runIngest } from "@askkevin/db";
import { createDphSource } from "@askkevin/providers";

export const runtime = "nodejs";
export const maxDuration = 300;

const PORTAL_API = "https://ga.healthinspections.us/stateofgeorgia/API/index.cfm";

export async function GET(req: Request): Promise<Response> {
  const { db, close } = createDb(process.env.DATABASE_URL ?? "");
  const dph = createDphSource({ baseUrl: PORTAL_API, delayMs: 1000 });
  const handler = createIngestHandler({
    run: () => runIngest({ db, dph, now: new Date() }),
    cronSecret: process.env.CRON_SECRET,
  });
  try {
    return await handler(req);
  } finally {
    await close();
  }
}
