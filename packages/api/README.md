# @askkevin/api

Hono app (`createApp(deps)`) serving the restaurant picker API. `AppType` is exported for the typed `hc` client.

## Routes

- `GET /restaurants` -> `{ items, nextCursor, ratingFilterSkipped, mayHaveMore }`
- `GET /restaurants/pick` -> `{ item }` (random restaurant that passes the filters; `exclude` skips ids)
- `GET /restaurants/by-ids?ids=a,b,c` -> `{ items }` (at most 50 uuids, else `400 invalid_query`; items come back in the requested order, enriched like every other view; unknown and non-candidate ids are silently skipped and repeats deduped; a missing `ids` param is 400, an empty one gives `[]`)
- `GET /restaurants/:id` -> `{ item, inspections, sourceUrl }` (all stored inspections, newest first; 404 for unknown, malformed or non-candidate ids)

Errors: `400 {error:"invalid_query", issues}`, `400 {error:"invalid_cursor"}`, `404 {error:"not_found"}`, `500 {error:"internal"}`.

## Query string

| param | value |
| --- | --- |
| `areas` | comma list of `cherokee`, `forsyth`, `cobb`, `north-fulton`, `dunwoody` |
| `city` | city name |
| `near` | `lat,lng,radiusMi` |
| `bounds` | `n,s,e,w` |
| `cuisines` | comma list |
| `priceMin`, `priceMax` | 1-4 |
| `includeUnknownPrice` | `true` / `false` |
| `minGoogle` | 0-5 |
| `minReviews` | integer >= 0 |
| `minHealth` | 0-100 |
| `minGrade` | `A`, `B`, `C`, `F` |
| `includeNoInspection` | `true` / `false` |
| `sort` | `best` (default), `health`, `rating`, `distance`, `price` |
| `cursor` | from a previous `nextCursor` |
| `limit` | default 20, clamped to 1..50 |
| `exclude` | `/pick` only: comma list of ids |

Unknown params (including `minYelp`) are ignored; empty values count as absent.

## Paging and sorting

SQL filters (areas, city, near, bounds, cuisines) are evaluated only in the database; core never re-applies them. Cuisines match the tags stored at Google-match time. Health filters are applied locally on unenriched rows, and only the survivors are enriched (Google fetch). Price, rating and review filters run after enrichment.

A list request scans candidates in id order in batches of `max(limit, 10)` (at most 8 batches) until `limit` items pass. Without price/rating/review filters only as many rows as are returned get enriched. `nextCursor` is the id of the last returned item, so paging never repeats or skips an item. `nextCursor` can point at an empty final page when the last page was filled exactly. If the scan budget runs out first, the response may hold fewer than `limit` items with `mayHaveMore: true` and a cursor; keep paging.

`sort` is applied to the items of the returned page only. It does not reorder across pages: a global sort by rating or price would need ratings for every candidate, and ratings are cached in memory only, never stored. `sort=distance` without `near` falls back to the default (`best`) order.

`ratingFilterSkipped: ["google"]` means a rating filter could not be evaluated for some kept items: the provider is down or over budget, or the item has no Google match (so no rating info). Such items are kept.

## Pick

`/restaurants/pick` starts at a random uuid, wraps once, and scans up to 600 candidates (200 per SQL page). Health filters and `exclude` are applied locally, survivors are shuffled, and ratings are fetched for one item (no rating filters) or in groups of 5 until one passes. `{item, searchedAll}`: `searchedAll: true` with `item: null` means every candidate was evaluated and none matches; `searchedAll: false` with `item: null` means the scan cap stopped the search.

## Shortlists and sharing

Authentication is an injected dependency: `createApp({ ..., auth })` with `type Authenticator = (req: Request) => Promise<{ userId: string } | null>`. When `auth` is absent, returns `null`, or throws, every `/shortlists*` route answers `401 {"error":"unauthorized"}` (an authenticator error is never a 500 and is never echoed). Task 20 supplies the Clerk implementation. `GET /s/:token` never needs auth.

All paths below are under the `/api` mount. A list that is missing or belongs to someone else is always `404 {"error":"not_found"}` (never 403); malformed ids are 404 too.

| Endpoint | Result |
| --- | --- |
| `GET /shortlists` | `{shortlists: [{id, name, itemCount, createdAt, shared}]}`, newest first |
| `POST /shortlists` `{name}` | 201 `{shortlist}` |
| `GET /shortlists/:id` | `{shortlist, items: RestaurantView[]}` in position order, enriched like `/restaurants/:id` (provider failure gives unavailable ratings, not an error) |
| `PATCH /shortlists/:id` `{name}` | `{shortlist}` |
| `DELETE /shortlists/:id` | 204; cascades items and the share row |
| `POST /shortlists/:id/items` `{establishmentId}` | 200 `{shortlist, items}`; appends at the end, idempotent; non-candidate or unknown establishment is 404 |
| `DELETE /shortlists/:id/items/:establishmentId` | 204, idempotent |
| `PUT /shortlists/:id/order` `{establishmentIds}` | 200 `{shortlist, items}`; must be a permutation of the current items, else 400 `invalid_order` |
| `POST /shortlists/merge` `{establishmentIds}` | `{shortlistId, added, ignored}`; merges into the oldest list (creates "My shortlist" if none), idempotent, ignores unknown/non-candidate/malformed ids. For merging a signed-out local list on sign-in |
| `POST /shortlists/:id/share` | `{token, url: "/s/<token>"}`; returns the existing token while active; after a revoke it rotates to a new token (the old one stays dead) |
| `DELETE /shortlists/:id/share` | 204, idempotent; revokes the link |
| `GET /s/:token` | public `{name, items: RestaurantView[]}`; 404 for unknown, revoked, deleted-list or malformed tokens; `Cache-Control: no-store`, `X-Robots-Tag: noindex`; never contains owner data |

Tokens are 32 random bytes from `node:crypto`, base64url (43 chars, 256 bits), with no user data. `createApp({ randomToken })` overrides the generator for tests. Tokens are only compared through the database lookup.

Limits: 20 shortlists per user and 200 items per list (409 `{"error":"limit_reached"}`); names are trimmed, 1-60 chars (400 `invalid_body`); `merge` takes at most 200 ids (items beyond a list's cap are reported as `ignored`). Mutations take a per-user advisory lock, so concurrent merges and adds cannot exceed limits or duplicate rows.

## Operations

The in-memory rating cache and daily Google budget are per server instance, so the effective daily spend is instances x `GOOGLE_DAILY_BUDGET`.
