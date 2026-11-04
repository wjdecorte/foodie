// Operator CLI for a deployed (or local) database. Reads DATABASE_URL (and GOOGLE_PLACES_API_KEY
// for `match`) from the environment; nothing here runs at import time elsewhere.
//
//   pnpm --filter @askkevin/db ops migrate
//   pnpm --filter @askkevin/db ops ingest --county Cherokee [--county Forsyth] [--budget-min 30] [--loop]
//   pnpm --filter @askkevin/db ops match [--limit 100] [--refresh-limit 500] [--loop]
//
// `--loop` repeats ingest until every requested county is done, or match until a run makes no
// progress, so a first fill needs one command instead of many cron invocations.
import { createDphSource, createGoogle, DEFAULT_BASE_URL } from "@askkevin/providers";
import { createDb, migrate, runIngest, runMatching } from "../src/index.ts";

function flag(args: string[], name: string): string[] {
  const out: string[] = [];
  args.forEach((a, i) => {
    if (a === `--${name}` && args[i + 1] && !args[i + 1]!.startsWith("--")) out.push(args[i + 1]!);
  });
  return out;
}

function intFlag(args: string[], name: string, fallback: number): number {
  const v = flag(args, name)[0];
  if (v === undefined) return fallback;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new Error(`--${name} must be a non-negative number`);
  return n;
}

const [cmd, ...args] = process.argv.slice(2);
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}
const { db, close } = createDb(url);

try {
  if (cmd === "migrate") {
    await migrate(db);
    console.log("migrations applied");
  } else if (cmd === "ingest") {
    const counties = flag(args, "county");
    const budgetMs = intFlag(args, "budget-min", 4) * 60_000;
    const dph = createDphSource({ baseUrl: DEFAULT_BASE_URL, delayMs: 1000 });
    for (;;) {
      const r = await runIngest({ db, dph, now: new Date(), budgetMs, ...(counties.length ? { counties } : {}) });
      console.log(JSON.stringify(r));
      if (r.done || r.failedCounties.length || !args.includes("--loop")) break;
    }
  } else if (cmd === "match") {
    const key = process.env.GOOGLE_PLACES_API_KEY;
    if (!key) throw new Error("GOOGLE_PLACES_API_KEY is not set");
    const google = createGoogle({ apiKey: key });
    const limit = intFlag(args, "limit", 100);
    const refreshLimit = intFlag(args, "refresh-limit", 500);
    for (;;) {
      const r = await runMatching({ db, google, now: new Date(), limit, refreshLimit });
      console.log(JSON.stringify(r));
      const progress = r.matched + r.queued + r.rejected + r.refreshed + r.cleared;
      if (progress === 0 || !args.includes("--loop")) break;
    }
  } else {
    console.error("usage: ops <migrate | ingest [--county X] [--budget-min N] [--loop] | match [--limit N] [--refresh-limit N] [--loop]>");
    process.exitCode = 1;
  }
} finally {
  await close();
}
