import type { MiddlewareHandler } from "hono";
import type { Authenticator } from "./routes/restaurants";

export type AuthEnv = { Variables: { userId: string } };

/**
 * Requires a signed-in user. No authenticator, a null result, or a thrown error all
 * answer 401 (a throwing authenticator must never surface as 500 or leak its message).
 */
export function requireUser(auth: Authenticator | undefined): MiddlewareHandler<AuthEnv> {
  return async (c, next) => {
    let userId: string | null = null;
    if (auth) {
      try {
        const who = await auth(c.req.raw);
        if (who && typeof who.userId === "string" && who.userId) userId = who.userId;
      } catch {
        userId = null;
      }
    }
    if (!userId) return c.json({ error: "unauthorized" as const }, 401);
    c.set("userId", userId);
    await next();
  };
}
