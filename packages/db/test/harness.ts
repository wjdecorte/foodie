import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { createDb, type Db } from "../src/client.ts";
import { migrate } from "../src/migrate.ts";

// Official postgis/postgis images are amd64-only; imresamu/postgis is the multi-arch community build.
export const POSTGIS_IMAGE =
  process.env["POSTGIS_IMAGE"] ??
  (process.arch === "arm64" ? "imresamu/postgis:17-3.5-bookworm" : "postgis/postgis:17-3.5");

/** Starts a throwaway PostGIS container, applies migrations, returns a Drizzle db. */
export async function createTestDb(): Promise<{ db: Db; url: string; close(): Promise<void> }> {
  let container;
  try {
    container = await new PostgreSqlContainer(POSTGIS_IMAGE).start();
  } catch (err) {
    throw new Error(
      `createTestDb: could not start the PostGIS test container (is Docker running?): ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }
  const url = container.getConnectionUri();
  const { db, close: closeDb } = createDb(url);
  try {
    await migrate(db);
  } catch (err) {
    await closeDb();
    await container.stop();
    throw err;
  }
  return {
    db,
    /** Connection string, for pointing another process (e.g. the e2e web server) at the same database. */
    url,
    async close() {
      await closeDb();
      await container.stop();
    },
  };
}
