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

SQL filters (areas, city, near, bounds, cuisines) run in the database. Price, rating and health filters run after enrichment. A request scans candidates in id order in batches of `3 x limit` (at most 5 batches) until `limit` items pass. `nextCursor` is the id of the last returned item, so paging never repeats or skips an item. If the scan budget runs out first, the response may hold fewer than `limit` items with `mayHaveMore: true` and a cursor; keep paging.

`sort` is applied to the items of the returned page only. It does not reorder across pages: a global sort by rating or price would need ratings for every candidate, and ratings are cached in memory only, never stored.

`ratingFilterSkipped: ["google"]` means a rating filter could not be evaluated for some items (no Google match, provider down, over budget) and they were kept.
