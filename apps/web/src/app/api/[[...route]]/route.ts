import { Hono } from "hono";
import { handle } from "hono/vercel";
import { createApp, createMemoryBudget, createMemoryCache, safeMessage } from "@askkevin/api";
import { createDb } from "@askkevin/db";
import { selectE2eFakeGoogle } from "@askkevin/api/e2e-support";
import { createGoogle } from "@askkevin/providers";

// Route segment config (dynamic/runtime) is rejected under cacheComponents; handlers that read the
// request are dynamic and the Node runtime is the default.
//
// Nothing here touches env or the database at import time (keeps `next build` env-free).
const cache = createMemoryCache();
const dailyBudget = (): number => {
  const n = Number(process.env.GOOGLE_DAILY_BUDGET);
  return Number.isFinite(n) && n >= 0 && process.env.GOOGLE_DAILY_BUDGET ? n : 2000;
};
let budget: ReturnType<typeof createMemoryBudget> | undefined;
let handler: ((req: Request) => Response | Promise<Response>) | undefined;

function build(): (req: Request) => Response | Promise<Response> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const key = process.env.GOOGLE_PLACES_API_KEY;
  budget ??= createMemoryBudget({ daily: { google: dailyBudget() } });
  const { db } = createDb(url);
  // The guard reads NODE_ENV at runtime (it is "production" under `next start` and on Vercel).
  // E2E only: a deterministic fake Google, active solely when NODE_ENV !== "production" AND
  // ASK_KEVIN_E2E_FAKE_GOOGLE === "1" (guard enforced inside selectE2eFakeGoogle; null otherwise).
  const google = selectE2eFakeGoogle() ?? (key ? createGoogle({ apiKey: key }) : null);
  const app = new Hono().basePath("/api").route("/", createApp({ db, google, cache, budget }));
  return handle(app);
}

function serve(req: Request): Response | Promise<Response> {
  try {
    handler ??= build();
  } catch (err) {
    console.error("api error:", safeMessage(err));
    return Response.json({ error: "internal" }, { status: 500 });
  }
  return handler(req);
}

export const GET = serve;
