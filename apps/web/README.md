# Ask Kevin web app

Next.js 16 (App Router, `cacheComponents` on) with Tailwind v4. The API (`@askkevin/api`) is mounted at `/api`.
Design tokens come from `@askkevin/ui-tokens` (Exit Services Panel).

## Commands

```bash
pnpm --filter @askkevin/web dev          # needs DATABASE_URL (see below)
pnpm --filter @askkevin/web build        # env-free
pnpm --filter @askkevin/web test         # Vitest: pure lib tests, 80% coverage floor over src/lib/**
pnpm --filter @askkevin/web test:e2e     # Playwright (needs Docker and a Chromium download, see below)
```

## End-to-end tests (Playwright)

```bash
pnpm --filter @askkevin/web exec playwright install chromium   # once; add --with-deps on a bare Linux CI box
pnpm --filter @askkevin/web test:e2e                           # headless; set CI=1 for retries and an HTML report
pnpm --filter @askkevin/web exec playwright test e2e/filters.spec.ts -g "keyboard"   # one spec / title
```

What `e2e/global-setup.ts` does for every run (no manual setup, no `.env` needed):

1. Starts a throwaway PostGIS container through `@askkevin/db/testing` (`createTestDb`: migrated, torn down at the end). **Docker must be running.**
2. Seeds about 40 synthetic restaurants (`e2e/seed-data.ts`, labeled synthetic in the file) across all five areas, with coordinates, `fake-*` Google place ids, cuisine tags and 0-5 inspections each (some with none). Inspection dates are relative to today, so they stay inside the 24-month window.
3. Starts `next dev` on a free port with `DATABASE_URL` pointing at that container, `ASK_KEVIN_E2E_FAKE_GOOGLE=1` and `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=e2e-fake-key` (public, test-only), in its own `.next-e2e` directory (it does not clash with your own `next dev`). The URL is published as `E2E_BASE_URL`; specs import `test` from `e2e/fixtures.ts`, which uses it as the base URL.
4. Starts a second `next dev` (`.next-e2e-nokey`) WITHOUT a map key, published as `E2E_BASE_URL_NOKEY`, for the "no key" spec (`test.use({ server: "nokey" })`). `NEXT_PUBLIC_*` values are inlined at compile time, so a second server is the simplest robust way to test the keyless build without test-only branches in production code.

Why not Playwright's `webServer`: it starts before `globalSetup`, so it cannot receive the container's `DATABASE_URL`.

### Fake Google

`packages/api/src/e2e-support.ts` (`createFakeGoogleForE2E`, import path `@askkevin/api/e2e-support`) derives rating, review count, price tier and cuisine from the Google place id. The API route uses it only when `NODE_ENV !== "production"` **and** `ASK_KEVIN_E2E_FAKE_GOOGLE === "1"`; the factory also throws in production, and both are unit-tested. The seed picks place ids whose derived cuisine and price tier match each restaurant's designed values, so specs can compute exact expectations from the same data.

### Writing a spec

```ts
import { expect, test } from "./fixtures";
import { SEED, namesWhere, gradeOf, priceOf } from "./seed-data";
```

`seed-data.ts` also exports reference helpers (`gradeOf`, `priceOf`, `namesWhere`) so assertions are about names, not counts that drift with the seed.

## Map (Google Maps JS API)

Environment variables (both are public, browser-side values):

| Variable | Required | Meaning |
| --- | --- | --- |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | for the map | Browser key. Without it the map pane shows "Map unavailable" and the rest of the app works; nothing is requested from Google. |
| `NEXT_PUBLIC_GOOGLE_MAP_ID` | optional | Cloud Map ID (needed for `AdvancedMarkerElement`). Defaults to `DEMO_MAP_ID`, which works for development; create a real Map ID for production. |

Key setup (Google Cloud console): enable **Maps JavaScript API** (and **Places API (New)** for the server-side ratings key, which is a separate, server-only key: `GOOGLE_PLACES_API_KEY`). The browser key must be restricted by **HTTP referrer** to the deployed origins (and `localhost` for development) and to the Maps JavaScript API only. Never reuse the Places server key in the browser.

Behaviour notes: the script loads on the client only, only when a key exists and the map pane is on screen (from `md` up immediately; on phones the first time the Map tab opens), through `@googlemaps/js-api-loader`'s `setOptions` / `importLibrary` (`maps`, `marker`). One marker per loaded result (the page size caps the count; no clustering in v1). Nothing from Google is stored; Google's own attribution and controls are left untouched.

The e2e suite replaces the Maps script with a fake (`e2e/fake-google-maps.ts`, served via `page.route` for `https://maps.googleapis.com/maps/api/js*`), so it never touches Google.
