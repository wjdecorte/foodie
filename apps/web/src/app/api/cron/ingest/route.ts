import { createDb, createIngestHandler, runIngest } from "@askkevin/db";
import { createDphSource } from "@askkevin/providers";

export const maxDuration = 300;

const PORTAL_API = "https://ga.healthinspections.us/stateofgeorgia/API/index.cfm";

export function GET(req: Request): Promise<Response> {
  return createIngestHandler({
    cronSecret: process.env.CRON_SECRET,
    run: async () => {
      const url = process.env.DATABASE_URL;
      if (!url) throw new Error("DATABASE_URL is not set");
      const { db, close } = createDb(url);
      try {
        return await runIngest({ db, dph: createDphSource({ baseUrl: PORTAL_API, delayMs: 1000 }), now: new Date() });
      } finally {
        await close();
      }
    },
  })(req);
}
