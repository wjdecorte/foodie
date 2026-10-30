import { spawn, type ChildProcess } from "node:child_process";
import { rmSync } from "node:fs";
import { once } from "node:events";
import net from "node:net";
import path from "node:path";
import { createTestDb } from "@askkevin/db/testing";
import { seedDatabase } from "./seed";

/*
 * Starts everything the e2e suite needs, in one place:
 *   1. a throwaway PostGIS container (migrated) via @askkevin/db/testing, seeded with synthetic data;
 *   2. `next dev` on a free port with DATABASE_URL and ASK_KEVIN_E2E_FAKE_GOOGLE=1, and
 *      NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=e2e-fake-key (a public, test-only value: the map code then
 *      runs against the fake Maps script served by e2e/fake-google-maps.ts);
 *   3. a second `next dev` (own distDir) WITHOUT the map key, for the "no key" spec. NEXT_PUBLIC_*
 *      values are inlined at compile time, so a separate server is the simplest robust way to test
 *      the keyless build without conditionals in production code.
 *
 * Why not Playwright's `webServer` option: Playwright starts webServer BEFORE globalSetup runs, so
 * DATABASE_URL (only known after the container starts) could not reach it. The server is therefore
 * spawned here, and its URL is published to the workers as E2E_BASE_URL (see e2e/fixtures.ts).
 *
 * `next dev` (not `next start`) is deliberate: the fake Google provider is disabled when
 * NODE_ENV === "production".
 */

const WEB_ROOT = path.resolve(import.meta.dirname, "..");

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address() as net.AddressInfo;
      srv.close(() => resolve(port));
    });
  });
}

async function waitFor(url: string, child: ChildProcess, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let last = "";
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`next dev exited early (code ${child.exitCode})\n${last}`);
    try {
      const res = await fetch(url);
      if (res.ok) return;
      last = `HTTP ${res.status}`;
    } catch (err) {
      last = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`timed out waiting for ${url}: ${last}`);
}

const BASE_ENV = (dbUrl: string): NodeJS.ProcessEnv => ({
  ...process.env,
  NODE_ENV: "development",
  DATABASE_URL: dbUrl,
  ASK_KEVIN_E2E_FAKE_GOOGLE: "1",
  ASK_KEVIN_E2E: "1", // e2e server only: hides the dev indicator (see next.config.ts)
  GOOGLE_PLACES_API_KEY: "",
  NEXT_TELEMETRY_DISABLED: "1",
});

export default async function globalSetup(): Promise<() => Promise<void>> {
  // Stale Turbopack caches from an interrupted earlier run can send the dev server into a rebuild loop; both dist dirs are throwaway.
  for (const dir of [".next-e2e", ".next-e2e-nokey"]) rmSync(path.join(WEB_ROOT, dir), { recursive: true, force: true });
  const testDb = await createTestDb();
  const servers: ChildProcess[] = [];
  const teardown = async (): Promise<void> => {
    for (const server of servers) {
      if (server.pid && server.exitCode === null) {
        try {
          process.kill(-server.pid, "SIGTERM"); // whole process group (next dev spawns workers)
        } catch {
          /* already gone */
        }
        await Promise.race([once(server, "exit"), new Promise((r) => setTimeout(r, 5000))]);
      }
    }
    await testDb.close();
  };
  const start = async (env: NodeJS.ProcessEnv): Promise<{ base: string; server: ChildProcess; log: () => string }> => {
    const port = await freePort();
    const server = spawn(path.join(WEB_ROOT, "node_modules/.bin/next"), ["dev", "--port", String(port), "--hostname", "127.0.0.1"], {
      cwd: WEB_ROOT,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
      env,
    });
    servers.push(server);
    let log = "";
    server.stdout?.on("data", (d) => (log += String(d)));
    server.stderr?.on("data", (d) => (log += String(d)));
    return { base: `http://127.0.0.1:${port}`, server, log: () => log.slice(-4000) };
  };
  try {
    await seedDatabase(testDb.db);
    // Separate dist directories from a developer's own `next dev` (.next) and from each other.
    const keyed = await start({
      ...BASE_ENV(testDb.url),
      NEXT_DIST_DIR: ".next-e2e",
      NEXT_PUBLIC_GOOGLE_MAPS_API_KEY: "e2e-fake-key",
    });
    const nokey = await start({
      ...BASE_ENV(testDb.url),
      NEXT_DIST_DIR: ".next-e2e-nokey",
      NEXT_PUBLIC_GOOGLE_MAPS_API_KEY: "",
    });
    try {
      // Warm the page and the API (first request compiles the route).
      await waitFor(`${keyed.base}/api/restaurants?limit=1`, keyed.server, 180_000);
      await waitFor(`${keyed.base}/`, keyed.server, 180_000);
      await waitFor(`${nokey.base}/`, nokey.server, 180_000);
    } catch (err) {
      throw new Error(`${err instanceof Error ? err.message : String(err)}\n--- next dev output ---\n${keyed.log()}\n${nokey.log()}`);
    }
    process.env["E2E_BASE_URL"] = keyed.base;
    process.env["E2E_BASE_URL_NOKEY"] = nokey.base;
    return teardown;
  } catch (err) {
    await teardown();
    throw err;
  }
}
