# Georgia DPH inspection portal adapter

**Risk:** this reads the *undocumented internal API of a vendor portal* (Tyler
Technologies "Public Portals", Georgia Dept. of Public Health food-service inspections).
It is not a published API; it may change or disappear without notice. **User-approved on
2026-10-29** (the user chose this over an Open Records request or a vendor feed).
Endpoints below were discovered on **2026-10-29** by reading the portal's own front-end
JS (`/publicportals/main.js`, `libs/helpers.js`, `backbone-app/*.js`) and are all plain
unauthenticated `GET`s returning JSON. No login, token, cookie, CAPTCHA or robots.txt
(404) applies; the portal shows no terms of use. If that ever changes, stop.

Portal page: `https://ga.healthinspections.us/stateofgeorgia/`
Base URL used (`DEFAULT_BASE_URL`): `https://ga.healthinspections.us/stateofgeorgia/API/index.cfm`
Note the state portal excludes Gwinnett, Newton and Rockdale (not our counties).

## Endpoints

| Purpose | Request |
|---|---|
| Filter options (cities, counties, permit types) | `GET {base}/filters` |
| Establishment search, paged | `GET {base}/search/{filterJson}/{page}` |
| Inspections for one establishment | `GET {base}/inspectionsData/{facilityId}` |

`filterJson` is URL-encoded JSON whose values are **base64** strings:
`{"county":"<b64 UPPERCASE county>","permitType":"<b64 'Food Service'>","keyword":"<b64 ''>"}`.
(The county list comes from `/filters`, uppercase, e.g. `CHEROKEE`.) `page` is a zero-based
page index; each page holds **5** establishments, sorted by most recent inspection first.
An out-of-range page returns `[]`, which is how pagination ends. A county therefore costs
roughly `ceil(n / 5) + 1` requests (Fulton/DeKalb: thousands of establishments => many
minutes at the enforced 1 req/s). Plan ingest runs accordingly.

`facilityId` is the opaque base64 `id` from the search response; it is URL-encoded
(`=` -> `%3D`). An invalid id returns an HTTP 500 HTML page (surfaced as `DphRequestError`
after retries).

## Response shapes

Search: array of
`{ id, name, mapAddress: "STREET \r\nCITY, GA ZIP", columns: {"0": address, "1": "Phone Number: ...", "2": "Permit Type: Food Service", "3": "Permit Number: ...", "4": "Last Inspection Score: 96", "5": "Last Inspection Date: MM-DD-YYYY", ...} }`.
The county is not in the payload; `parseEstablishmentList(payload, county)` takes it from the
caller. Parsers look values up by label, never by column index.

Inspections: array (newest first) of
`{ inspectionId, facilityId, printablePath, columns: {"0": "Date: MM-DD-YYYY", "1": "Inspection Purpose: Routine", "2": "Score: 96", "3": "Inspector: ..."}, violations: {...} }`.
We keep only `inspectionId` (-> `id`), the date (-> ISO `YYYY-MM-DD`) and the score
(integer 0-100). Entries with a blank score are skipped. Inspector names and violation
details are never stored.

## API

- `DphRecord.lastInspectedOn` is the ISO form of the list's "Last Inspection Date" (null if absent/unparseable); ingest uses it to skip re-fetching unchanged inspections.
- `listEstablishmentsPage(county, page)`: one zero-based page; `[]` past the end; page 0
  empty throws `DphLayoutError` (a bad filter/encoding must not look like "no restaurants").
  Use this for resumable, time-budgeted crawls.
- `listEstablishments(county, {maxPages = 5000, onPage})`: convenience crawl, deduped by
  `dphId` (first wins); ends on an empty page or a page with zero new ids. Pages shift
  during long crawls, so a completed crawl may miss records; re-crawl weekly. At the cap it
  throws `DphPageCapError` with `error.partial`.
- County must be one of Cherokee, Forsyth, Cobb, Fulton, DeKalb (case-insensitive), else
  `DphInputError` before any network call.

## Behaviour

- Parsers validate with zod; any unexpected shape throws `DphLayoutError` (never `[]`).
- `User-Agent: AskKevin/0.1 (+mailto:contact@example.invalid)`.
- One request at a time; at least 1000 ms from the previous request's completion to the next
  start (`delayMs` below 1000 is raised). Pacing state is per `createDphSource` instance:
  use one instance per process.
- 429 / 5xx / network errors / 30 s per-request timeout: exponential backoff (2 s, 4 s, 8 s),
  3 retries, then `DphRequestError`. `Retry-After` on 429/503 (seconds or HTTP-date, capped at
  60 s) is honoured if larger than the backoff. Retried/failed response bodies are cancelled.
- Circuit breaker: after 5 consecutive failed calls (each having exhausted its retries) every
  call throws `DphCircuitOpenError` for 5 minutes, then one probe is allowed; success resets. Other 4xx fail immediately. Never bypass rate limits or protection.
- Kill switch: env `DPH_INGEST_ENABLED` set to `false`, `0` or `off` (case-insensitive) makes
  every call throw `DphDisabledError` before any network access; it is re-checked before each
  attempt, including retries.
- Closed/inactive establishments: the search payload carries no status flag; they simply
  stop receiving inspections (the 24-month health window in core handles staleness).

## Fixtures (`test/fixtures/dph/`)

Real responses captured 2026-10-29, trimmed: first page (5 records) per county of ours
(Cherokee also pages 1-2 for pagination tests), two inspection details (6 and 2
inspections) with inspector names, report paths and phone numbers redacted and long notes truncated.
`detail-none.json` (`[]`) and `list-empty.json` (`[]`, real response for an out-of-range
page) are minimal; `changed-shape.json` is hand-made. No closed-place fixture was easy to find.
