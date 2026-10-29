# Ask Kevin — Spec Design

Status: **DRAFT v2 for review. No code until approved.**
Date: 2026-10-29
Revision 3: Yelp dropped from v1 (user decision, cost and terms; Google ratings only); coordinates come from the Google match; DPH read via the portal's internal JSON endpoints.
Revision 2: renamed to Ask Kevin; northern Fulton defined by city list; design checked against Impeccable v4.8.0; testing strategy expanded.

## 1. Purpose and scope

A restaurant picker that answers "where should we eat tonight?" for a small personal circle, built so it can grow into a public product. Each restaurant shows location, cuisine, average price, Google and Yelp reviews, and a Georgia Department of Public Health (DPH) inspection score (averaged across inspections). Users filter on all of these.

**Confirmed decisions**

| Topic | Decision |
|---|---|
| Audience | Personal / small group first; public product is a possible later step |
| Geography (v1) | Cherokee, Forsyth and Cobb counties in full, plus northern Fulton defined by city: Milton, Alpharetta, Roswell, Johns Creek, Sandy Springs, Dunwoody (Georgia) |
| v1 features | Browse + filter, restaurant detail, shortlist/favorites, "pick one for me", map view, accounts and sharing |
| Third-party data | Live lookups for Google (Yelp deferred after v1) with light caching; own database for our data (health scores, favorites) |
| Health data | Scheduled ingest from the DPH inspections portal |
| Stack | TypeScript end to end; web first, Expo/React Native mobile later |
| Look and feel | Warm and friendly |

**Out of scope for v1:** reservations, ordering, user-written reviews, menus, regions beyond the four counties, native mobile app (designed for, not built).

**Success:** you can open the app, set a few filters, and within a minute have a shortlisted or randomly picked restaurant you trust, with every number traceable to its source.

## 2. Name

Name: **Ask Kevin**. It credits Kevin directly and fits the product's promise: when you can't decide, you ask Kevin. The name lives in a single config constant, so changing it later is a one-line edit.

## 3. Users and key scenarios

- **Decider (primary):** at the end of a workday or on a weekend, wants a good, clean, nearby option fast. Success is one confident choice, not a long browse.
- **Group member:** receives a shared shortlist link and weighs in without needing an account.
- Scenarios: (1) filter to "Italian, $$, 4.3+ rating, health score 90+, within 10 mi" and scan results; (2) hit "Pick one for me" on the filtered set; (3) save three places to a list and share the link; (4) check why a place's health score looks low (inspection history).

## 4. Features

### 4.1 Restaurant data shown

| Field | Source | Notes |
|---|---|---|
| Name, address, lat/lng | DPH establishment record, matched to Google Place | Coordinates refreshed on a 30-day cycle per Google terms |
| Cuisine | Google `primaryType`/types and Yelp categories, normalized to our tag list | Multiple tags allowed |
| Average price | Google price level / Yelp `$`–`$$$$`, normalized to 1–4 | Shown as `$`–`$$$$`; blank when neither provider has it |
| Google rating + count | Google Places, live | Shown with Google attribution |
| Yelp rating + count | Yelp Fusion, live | Shown with Yelp logo/attribution and link back |
| Health score | DPH portal ingest | See 4.2 |

### 4.2 Health score definition

- **Average score** = mean of the restaurant's inspections in the last 24 months, using at most the 5 most recent. (Chosen to reflect current practice while smoothing one bad day.)
- Displayed as a number (0–100) and a letter grade: A 90+, B 80–89, C 70–79, Fail <70 (grade bands to be confirmed against DPH before launch).
- Detail view shows the latest inspection date and score, the full inspection list, key violations when the portal exposes them, and a link to the official DPH record.
- No inspections found: show "No inspection on record", never zero. Excluded from health-score filtering unless the user opts in.

### 4.3 Filtering

All filters combine with AND and are reflected in the URL so a filtered view is shareable.

| Filter | Control | Behavior |
|---|---|---|
| Location | Area chips (Cherokee, Forsyth, Cobb, North Fulton, Dunwoody), city search, "near me" + radius, map-bounds search | Areas follow the v1 city allowlist (see risk 4) |
| Cuisine | Multi-select chips with search | OR within the filter |
| Price | `$`–`$$$$` range | Restaurants with unknown price are included only if "include unknown" is on |
| Reviews | Minimum Google rating, minimum Yelp rating, minimum review count | Each optional |
| Health score | Minimum average score or grade chips | See 4.2 for missing data |

Sorting: best match (default: blended rating weighted by review count), health score, rating, distance, price.

### 4.4 Other v1 features

- **Shortlist / favorites:** works signed-out (local storage), syncs and persists once signed in.
- **Pick one for me:** random choice from the current filtered results, with "not this one" to re-roll.
- **Map view:** results plotted on a Google Map (Google terms require Places data to appear on a Google map, which is why we do not use another map provider). List and map stay in sync.
- **Accounts and sharing:** sign-in, shortlists synced across devices, read-only share link for a shortlist.

## 5. Screens and states

1. **Browse:** filter bar, results list, map toggle (split view on desktop, toggle on mobile).
2. **Restaurant detail:** header with name, cuisine, price; health and review blocks side by side; location map; inspection history; save and share actions.
3. **Shortlist:** saved places, reorder, share link.
4. **Pick for me:** result card with re-roll.
5. **Account:** minimal sign-in/out.

Required states: first-run, loading (skeletons), empty results (suggest which filter to relax), partial data (rating provider down: show the other, mark the missing one), error with retry, offline.

## 6. Design direction (Impeccable)

Mode: **Operate** (task-focused app UI). Checked against Impeccable v4.8.0 (`operate.md`, `craft-floor.md`). Scanability and consistency win; the warm, friendly personality lives in precise details, not in decoration. The app should feel familiar enough to trust at first glance.

**Feel and world**
- Warm and friendly, like a recommendation from a friend: approachable, a little playful, never childish or cluttered. Copy speaks plainly and kindly ("Nothing matches yet. Try relaxing the price filter.").
- Light and dark themes both ship, following the system setting. The main use scene is a phone or laptop in the evening, indoors, deciding quickly.

**Color**
- **Restrained** (Operate floor). Warm neutral surfaces with a second warm neutral layer for the filter bar and panels. One accent color, used only for primary actions, current selection, and state, never for decoration or inactive states.
- Semantic vocabulary is standardized once: hover, focus, active, disabled, selected, loading, error, warning, success.
- Contrast: text 4.5:1 or better, large text 3:1, placeholders included, checked in both themes. Secondary text is tinted from the surface hue, never plain gray.

**Typography**
- One well-tuned sans family for headings, labels, and data (display fonts stay out of labels and buttons). Fixed rem scale with a tight ratio (1.125–1.2), not fluid sizes.
- Tabular numerals for ratings, prices, and scores so columns align and scanning is fast.
- Prose, such as inspection notes, stays within 65–75ch.

**Hierarchy and layout**
- A restaurant is a dense **list row**, not a grid of identical icon-plus-heading cards. Name and cuisine come first, then three aligned data slots: rating, price, health. Nested cards are not used.
- **Health grade badge:** letter plus number, never color alone. Grade A is calm; low grades are clearly flagged without alarm styling. Status is shown with a badge, not a thick colored side border.
- The filter bar stays visible while scrolling. Desktop is a split list/map; phone is a list/map toggle. Responsive behavior is structural (columns collapse), not fluid type.
- Filter menus and popovers use `<dialog>`, the popover API, or a portal so nothing clips inside scroll containers. On phone, filters open inline or as a sheet only when needed; a modal is the last choice, not the first.
- Touch targets are comfortable for one-handed use.

**Components and states**
- Every interactive component defines default, hover, focus, active, disabled, loading, and error. Same button shape, same form-control vocabulary, and one icon library at one stroke weight across all screens.
- Loading uses skeleton rows, not centered spinners. Empty states teach (they name the filter to relax). Partial-data states mark which provider is missing.

**Motion**
- 150–250 ms transitions that convey state only (filter applied, row saved, re-roll). One authored moment: the "Pick one for me" reveal. No page-load choreography. Honors reduced-motion.

**Browser-level details**
- Theme text selection, caret, focus rings, scrollbars (only if consistent with the system look), and underline offset from the palette.

**Accessibility**
- WCAG 2.2 AA, fully keyboard-operable filters with visible focus, labeled controls, screen-reader text for ratings and grades, and no information conveyed by color alone.

**Avoid (refused by Impeccable)**
- Eyebrow or kicker labels above headings; numbered sections; hero-metric tiles; gradient text; decorative glass/blur; hard offset shadows; sparklines or progress rings as filler; emoji or unicode glyphs as icons; stock-photo grids.

**Process:** concrete tokens (palette, type, spacing) are produced in a design phase using Impeccable after spec approval, recorded in `PRODUCT.md` and `DESIGN.md`, and verified against the render at phone and desktop sizes before UI code is considered done.

## 7. Architecture

### 7.1 Approach

Three options were considered:

1. **Next.js app with a shared typed API package (recommended).** One TypeScript monorepo; web is Next.js, the API is a framework-independent package mounted in Next route handlers, and a future Expo app calls the same API and reuses the same types and filter logic.
2. **Separate backend service plus SPA.** Cleaner boundary but more infrastructure to run for a personal-first app.
3. **Backend-as-a-service (e.g. Supabase only).** Fast to start, but filter and enrichment logic would live in vendor-specific functions and be harder to reuse across web and mobile.

Recommendation: option 1. It keeps one language, one deploy, and a clean path to mobile.

### 7.2 Repository layout

```
apps/
  web/            Next.js (App Router), React, Tailwind
  mobile/         Expo (later; not built in v1)
packages/
  api/            Hono routes, zod request/response schemas, typed client
  core/           Pure logic: filter engine, health-score averaging, normalization
  providers/      Google Places, Yelp, DPH adapters behind one interface each
  ui-tokens/      Design tokens shared by web and mobile
  db/             Schema, migrations, queries
```

Each package has one purpose and a narrow interface. `core` has no I/O, so it is unit-testable and reusable on mobile.

### 7.3 Tech choices

| Concern | Choice | Reason |
|---|---|---|
| Web | Next.js App Router, TypeScript, Tailwind | Fast to ship; SSR for shareable filtered URLs |
| API | Hono in `packages/api`, mounted in Next route handlers | Typed client usable from Expo; not tied to Next |
| Database | Postgres with PostGIS, via Vercel Marketplace (Neon) | Geo queries for radius and bounds; our own data lives here |
| Auth | Clerk (Marketplace) | Web and Expo SDKs; anonymous browsing preserved |
| Maps | Google Maps JS (web), react-native-maps later | Required by Google Places display terms |
| Cache | Short-TTL runtime cache for provider responses | Compliance and cost |
| Jobs | Vercel Cron triggering the DPH ingest, with Queues if volume demands it | Weekly refresh |
| Hosting | Vercel | Single deploy for web and API |
| Testing | Vitest (unit), Playwright (e2e) | |

### 7.4 Data model (own database)

- `establishment`: id, dph_id, name, address, city, county, area, lat, lng, type, google_place_id, yelp_id, match_confidence, coords_refreshed_at
- `inspection`: id, establishment_id, inspected_on, score, grade, violations (json), source_url
- `cuisine_tag` and `establishment_cuisine`: our normalized tags
- `user` (managed by Clerk), `shortlist`, `shortlist_item`, `share_token`

Stored: IDs, our derived data, and coordinates within refresh limits. **Not stored beyond short cache:** Google/Yelp ratings, review counts, and review text.

### 7.5 Data flow

1. **Ingest (weekly):** read the DPH portal for the four counties, upsert establishments and inspections, keep only food-service types that are restaurants.
2. **Match (on new establishment):** text-search Google Places by name plus address, then Yelp business match; store the IDs and a confidence level. Low-confidence matches go to a review list rather than being shown.
3. **Query:** `GET /restaurants` applies location, cuisine, price (where known), and health filters in SQL, producing a candidate set.
4. **Enrich:** fetch Google and Yelp data live (batched, cached briefly) for the candidate page only.
5. **Rating filters and sort:** applied after enrichment on the candidate set. To keep paging correct, the API over-fetches a bounded window and reports when the rating filter may have trimmed results.

### 7.6 API (v1)

- `GET /restaurants` — filters, sort, paging, bounds
- `GET /restaurants/:id` — detail, inspection history
- `GET /restaurants/pick` — random from filter set
- `GET/POST/DELETE /shortlists…` — authenticated; `GET /s/:token` — public read-only share
- All routes return typed, zod-validated payloads; the client is generated from the same schemas.

### 7.7 Error handling

- Provider timeout or quota: return the restaurant with that provider's block marked unavailable, never fail the whole list.
- Budget guard on Google/Yelp calls per day, with a degraded mode that shows health data only.
- DPH ingest failures alert and leave existing data in place; each score shows its "as of" date.

### 7.8 Testing and stability

Stability is a first-class requirement. Tests are written first (test-driven development) for all logic, and nothing merges or deploys with a failing gate.

**Layers**

| Layer | What it covers | Tools |
|---|---|---|
| Unit (`core`) | Health averaging (window, cap at 5, missing/duplicate/out-of-order inspections), grade bands, price and cuisine normalization, filter engine, sorting, random pick. Property-based tests for filter and averaging invariants (e.g. adding a filter never grows results) | Vitest, fast-check |
| Adapter contract (`providers`) | Google, Yelp, DPH adapters against recorded fixtures, including malformed, empty, rate-limited and changed-schema responses. Zod validation rejects unexpected shapes loudly | Vitest, recorded fixtures |
| DPH parser | Saved real portal pages (several counties, edge cases such as no inspections, re-inspections, closed places) so a layout change fails a test, not production | Vitest, HTML fixtures |
| Database | Migrations apply forward cleanly; geo queries (radius, bounds, area allowlist) return correct sets on seeded data, including Dunwoody/DeKalb and county edges | Vitest, throwaway Postgres/PostGIS |
| API integration | Every route end to end against the test DB with fake providers: filters, paging, auth rules, share-token access, provider failure and quota paths | Vitest, supertest-style client |
| Matching | Name+address matching precision on a labeled sample; confidence thresholds and review queue behavior | Vitest, labeled fixture set |
| End to end | Filter, sort, map sync, pick and re-roll, shortlist, share link, sign-in, signed-out local shortlist merge on sign-in, in desktop and mobile viewports | Playwright |
| Accessibility | Automated axe checks on every screen and state, keyboard-only flows, contrast in light and dark | Playwright + axe |
| Visual regression | Screenshot baselines for key screens and states at phone and desktop sizes, both themes | Playwright |
| Resilience | Provider outage, timeout and slow responses, DPH ingest failure mid-run, partial data, offline | Playwright, fault-injecting fakes |
| Performance | Query and enrich latency budgets; load test on the filter endpoint; bundle size budget | k6, CI budgets |
| Smoke / canary | After each deploy, hit health, list, detail and pick against production; a scheduled job does the same daily and alerts on failure | Playwright, scheduled check |
| Live-provider checks | A small scheduled suite against real Google, Yelp and DPH to catch API or layout drift early (not part of merge gates, to avoid flaky builds) | Scheduled CI job |

**Quality gates (CI, required to merge)**
- Type check and lint with zero errors; strict TypeScript.
- All unit, contract, DB, API integration, and e2e suites green; a flaky test is fixed or quarantined with an owner, never ignored.
- Coverage floor of 90% on `core` and `providers`, 80% overall; new code must not lower it.
- Accessibility and visual regression checks pass.
- Dependency audit and secret scanning pass.

**Runtime stability**
- Structured logging, error tracking, and uptime monitoring from the first deploy.
- Alerts on: ingest failure or staleness (data older than 10 days), provider error rate, p95 latency, match-queue growth.
- Feature flags for risky changes; staged rollout and one-step rollback on Vercel.
- Idempotent ingest and migrations, so reruns are safe.
- Each phase in section 10 has a "tests green and canary passing" exit criterion.

## 8. Path to mobile

- Everything business-related sits in `core`, `api`, and `providers`, with no web dependencies.
- Expo app reuses the typed API client and design tokens; screens are rebuilt natively.
- Interim: web app is responsive and installable as a PWA.
- Auth and shortlists are already account-based, so devices sync without migration.

## 9. Risks and open questions

| # | Item | Impact | Plan |
|---|---|---|---|
| 1 | DPH has no documented public API; the portal could change or restrict access | Health scores are core | Confirm terms of use; isolate behind the DPH adapter; keep last good data; fall back to a vendor |
| 2 | Yelp API access and cost (limited free tier) | Yelp reviews could be paid | Verify current plan limits before build; design degrades to Google-only |
| 3 | Google/Yelp terms limit caching and display | Affects public launch | Keep to live lookups; legal review before going public |
| 4 | "Northern Fulton" is not an official county, and **Dunwoody is in DeKalb County, not Fulton** | The ingest must cover a DeKalb city and filter Fulton by city | Location is defined as a city allowlist (Milton, Alpharetta, Roswell, Johns Creek, Sandy Springs, Dunwoody), not by county. Ingest pulls Fulton and DeKalb and keeps only those cities (plus all of Cherokee, Forsyth, Cobb). The county chips in the UI become "area" chips: Cherokee, Forsyth, Cobb, North Fulton and Dunwoody |
| 5 | Matching DPH names to Google/Yelp can fail | Missing or wrong ratings | Confidence score + review queue; show only confident matches |
| 6 | Rating filters apply after enrichment | Slower, paging edge cases | Bounded over-fetch (7.5); revisit if volume grows |
| 7 | Average price is not a precise figure from either provider | "Average price" shows a `$` tier, not a dollar amount | Accept for v1 |

## 10. Phasing

1. **Foundations:** monorepo, DB, `core` with tests, DPH ingest for one county.
2. **Matching and providers:** Google and Yelp adapters, matching pipeline, all four counties.
3. **Browse and filter:** API + web UI, map view.
4. **Detail, shortlist, pick-for-me.**
5. **Accounts and sharing.**
6. **Hardening:** states, accessibility, budget guards, deploy.

Each phase ends with something usable, with all of its tests written, green in CI, and the smoke check passing before the next phase starts.
