# @askkevin/api

Hono app (`createApp(deps)`) serving the restaurant picker API. `AppType` is exported for the typed `hc` client.

## Routes

- `GET /restaurants` -> `{ items, nextCursor, ratingFilterSkipped, mayHaveMore }`
- `GET /restaurants/pick` -> `{ item }` (random restaurant that passes the filters; `exclude` skips ids)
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

## Operations

The in-memory rating cache and daily Google budget are per server instance, so the effective daily spend is instances x `GOOGLE_DAILY_BUDGET`.
