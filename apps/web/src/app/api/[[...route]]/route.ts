import { Hono } from "hono";
import { handle } from "hono/vercel";
import { createApp, createMemoryBudget, createMemoryCache } from "@askkevin/api";
import { createDb } from "@askkevin/db";
import { createGoogle } from "@askkevin/providers";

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
  const app = new Hono()
    .basePath("/api")
    .route("/", createApp({ db, google: key ? createGoogle({ apiKey: key }) : null, cache, budget }));
  return handle(app);
}

function serve(req: Request): Response | Promise<Response> {
  try {
    handler ??= build();
  } catch (err) {
    const msg = (err instanceof Error ? err.message : String(err)).replace(/\w+:\/\/\S+/g, "[url]");
    console.error("api error:", msg);
    return Response.json({ error: "internal" }, { status: 500 });
  }
  return handler(req);
}

export const GET = serve;
