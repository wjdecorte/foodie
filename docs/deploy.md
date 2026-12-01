# Deploying Ask Kevin to Vercel

Vercel project: import the GitHub repo, set **Root Directory** to `apps/web` and enable
"Include source files outside of the Root Directory". `apps/web/vercel.json` schedules the DPH
ingest once a day (the Hobby plan allows nothing more frequent; Hobby is also non-commercial).

## 1. Database (Neon, PostGIS)

Create a Neon database, then in its SQL editor run `CREATE EXTENSION IF NOT EXISTS postgis;`.
Use the **pooled** connection string as `DATABASE_URL` on Vercel; use it for the commands below too.

## 2. Fill it from your machine

```bash
export DATABASE_URL='postgres://...'            # Neon connection string
export GOOGLE_PLACES_API_KEY='...'              # server-side Places key (New)

pnpm --filter @askkevin/db ops migrate
pnpm --filter @askkevin/db ops ingest --county Cherokee --budget-min 30 --loop
pnpm --filter @askkevin/db ops match --limit 100 --loop
```

Ingest is polite (1 request/second, 5 restaurants per request), so one county takes a while;
Fulton and DeKalb take much longer. For a demo, one or two counties is enough. `match` calls
Google Places and is billed against your Google account; start with a small `--limit`.
Both commands are resumable and safe to re-run.

`match` queues near-misses (score 0.6 to 0.85) for a human look. List them, then decide by id
(accept re-reads the place from Google; a place already matched elsewhere comes back `conflict`):

```bash
pnpm --filter @askkevin/db ops review
pnpm --filter @askkevin/db ops review --accept <id> --reject <id>
```

## 3. Vercel environment variables (Production and Preview)

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Neon pooled connection string |
| `CRON_SECRET` | long random string; Vercel sends it as a bearer token to the cron route |
| `GOOGLE_PLACES_API_KEY` | server-only Places key |
| `GOOGLE_DAILY_BUDGET` | max Google calls per day (default 2000) |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | browser Maps key, restricted by HTTP referrer to the Vercel domain |
| `NEXT_PUBLIC_GOOGLE_MAP_ID` | a real vector Map ID (the default `DEMO_MAP_ID` is for development) |

## 4. Check

Deploy a preview and open it. Then trigger the cron route once by hand:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://<deployment>/api/cron/ingest
```
