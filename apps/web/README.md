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

Map ID and colour scheme: `AdvancedMarkerElement` needs a Map ID, and the `marker` library and the `colorScheme: "FOLLOW_SYSTEM"` option only take effect for a **vector** Map ID whose style supports them. `FOLLOW_SYSTEM` follows the operating system's light/dark setting (there is no manual theme toggle in the app). `DEMO_MAP_ID` is for development only: create a real vector Map ID in the Google Cloud console for production.

Failure handling: if the script cannot load, the pane says "Map unavailable: Google Maps failed to load" with a "Try again" button (on phones, reopening the Map tab also retries). If Google rejects the key it calls the global `gm_authFailure`; the app shows "Map unavailable: the Google Maps key was rejected" (Google also paints its own error overlay). The handler is installed while the map pane is mounted and removed on unmount. The list always keeps working.

Markers use the documented clickable-marker API (`gmpClickable: true`, `title`, the `gmp-click` event); Google gives the marker element `role="button"` and `tabindex="0"`.

### Manual check with a real key

The e2e fake cannot prove how the real API behaves, so check these once with a real key (and again after upgrading the loader):

- [ ] The map loads with Google's attribution and controls visible (nothing covers them).
- [ ] Clicking a marker selects it (yellow with the check mark), the row scrolls into view and shows "Selected"; clicking again clears it.
- [ ] Tab reaches the markers; Enter and Space select; the white focus ring is fully visible and not clipped.
- [ ] "Show on map" pans and zooms (no cancelled pan); the map is not treated as user-moved afterwards.
- [ ] "Search this area" appears only after a real drag, wheel zoom or pinch, never just from loading, filtering, resizing or "Show on map"; a drag soon after the first load also shows it.
- [ ] Phone: the map loads only when the Map tab is first opened and re-fits when the tab is shown again.
- [ ] Switch the OS to dark: the map follows (vector Map ID) and the markers stay legible.
- [ ] Authentication failure: use a key with the wrong referrer; the notice "the Google Maps key was rejected" shows and the list works.
- [ ] Block `maps.googleapis.com`: the notice "failed to load" and "Try again" show; unblock and retry works.

## Restaurant detail page

`/restaurants/<id>` (`src/app/restaurants/[id]/page.tsx`). The frame (green header, Back to results) and a skeleton are prerendered; the async `params` is read behind Suspense and the restaurant is fetched in the browser from `GET /api/restaurants/:id` (typed `hc<AppType>` client, `fetchRestaurant`), like the browse page. Blocks, top to bottom: the blue header panel (name, cuisine, price, address, "Open in Google Maps"), Health and Google rating side by side (stacked on phones), a single-marker location map, and the full inspection history (a real table, newest first, not capped by the 24-month window; older rows say "Outside the average window").

- **Not found / errors.** An API 404 (unknown, malformed or non-candidate id) shows "Restaurant not found" with `<meta name="robots" content="noindex">`; a network failure or 5xx shows "Could not load this restaurant" with Retry. Because the fetch is client-side, the HTTP status of the document is always 200 (a real 404 would need a server-side lookup and `notFound()`, which would add a second data path next to the API for one status code). Revisit if the page is ever indexed.
- **Title.** Static "Restaurant – Ask Kevin" until loaded, then "<name> – Ask Kevin" (set on `document.title`).
- **Back to results.** Steps back in history when `document.referrer` is the browse page (filters and scroll restored by the browser), otherwise links to `/`. The href is always a browse URL; if `history.back()` goes nowhere (a link opened in a new tab) it navigates there after 400 ms.
- **Map.** One non-interactive marker (no role, no tab stop, no selection), `gestureHandling: "cooperative"`, fixed height; same "Map unavailable" notice as browse (no key, rejected key, failed load with Try again).
- **Reserved slots.** `data-slot="save"` (Task 19) and `data-slot="share"` (Task 20) in the header panel; they render nothing and have no width.

## Shortlist and Pick one for me

The signed-out shortlist is an ordered list of establishment ids in `localStorage` (`ask-kevin:shortlist:v1`), falling back to `sessionStorage` (the notice says "Saving is limited to this tab"), then memory only ("this page"). Pick one for me keeps its shown ids across Close: Pick after Close continues the same session without repeats. "Start over" appears only when every match has been shown; changing any filter also starts a new session.

The sessionStorage tier does not sync across tabs (browsers fire no `storage` events for it); only localStorage does. Reads merge the tiers (localStorage order first, then ids only sessionStorage holds). When a save cannot reach localStorage (quota, private mode) the whole list is written to sessionStorage together with an authoritative marker (`ask-kevin:shortlist:v1:authoritative`); while the marker is present only that tier is read, so removals, Clear, reorders and the 200 cap survive navigation and a stale localStorage copy is never merged back in. The next commit localStorage accepts migrates the list back and removes the marker and the sessionStorage copy. If the marker cannot be written the list is memory-only (the notice says "this page").

If the app ever becomes a standalone PWA, enable viewport-fit=cover AND add env(safe-area-inset-top/left/right) padding to the header and page shells.
