import path from "node:path";
import { migrate as drizzleMigrate } from "drizzle-orm/node-postgres/migrator";
import type { Db } from "./client.ts";

// Resolved lazily: bundlers (Next/Turbopack) evaluate this module at build time, where
// import.meta.dirname is undefined; migrate() only ever runs in Node.
export const migrationsFolder = () => path.join(import.meta.dirname, "..", "migrations");

/** Applies pending SQL migrations; safe to call repeatedly. */
export async function migrate(db: Db): Promise<void> {
  await drizzleMigrate(db, { migrationsFolder: migrationsFolder() });
}
