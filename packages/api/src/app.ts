import { Hono } from "hono";
import { InvalidCursorError } from "@askkevin/db";
import { restaurantRoutes, type AppDeps, type Authenticator } from "./routes/restaurants";
import { shortlistRoutes } from "./routes/shortlists";

export type { AppDeps, Authenticator };

/** Strips URLs (which may embed credentials) from a message before logging. */
export function safeMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.replace(/\w+:\/\/\S+/g, "[url]");
}

export function createApp(deps: AppDeps) {
  return new Hono()
    .route("/", restaurantRoutes(deps))
    .route("/", shortlistRoutes(deps))
    .notFound((c) => c.json({ error: "not_found" as const }, 404))
    .onError((err, c) => {
      if (err instanceof InvalidCursorError) return c.json({ error: "invalid_cursor" as const }, 400);
      console.error("api error:", safeMessage(err));
      return c.json({ error: "internal" as const }, 500);
    });
}

export type AppType = ReturnType<typeof createApp>;
