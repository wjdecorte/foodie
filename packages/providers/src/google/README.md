# Google Places API (New) adapter

Google is the only rating/match provider in v1 (Yelp was dropped). Interfaces are
provider-agnostic (`RatingProvider`, `MatchProvider`) so Yelp can be added later.
`createGoogle({apiKey, fetch?, baseUrl?, timeoutMs=3000, concurrency=5})` implements both.

Base URL: `https://places.googleapis.com/v1`. Auth: `X-Goog-Api-Key` header only (never in
the URL, logs or error messages). Field selection: `X-Goog-FieldMask` header, always set.

| Purpose | Request | Field mask |
|---|---|---|
| Match a DPH record to a place | `POST /places:searchText` body `{textQuery, locationBias?, maxResultCount: 5}` | `places.id,places.displayName,places.formattedAddress,places.location,places.primaryType,places.types,places.businessStatus` |
| Re-read a matched place (`lookup(placeId)`) | `GET /places/{placeId}` | `id,displayName,formattedAddress,location,types,primaryType,businessStatus` |
| Ratings for a place | `GET /places/{placeId}` | `id,rating,userRatingCount,priceLevel,primaryType,types,googleMapsUri,businessStatus` |

With coordinates the query is `name` plus a 500 m circular `locationBias`; without them
(DPH records have none) there is no bias and the query is `"name address"`.

`lookup(placeId, signal?)` returns a `MatchCandidate`, or `null` on HTTP 404 (place gone); it
is used to refresh stored coordinates (Google allows storing them for at most 30 days) and
shares the error mapping and key-safety rules of the other methods.

`isFoodPlace({types, primaryType})` (`food.ts`) decides whether a search result is a
restaurant-like business: an allowlist of food types plus any `*_restaurant`; schools,
hospitals and lodging (as primary type) and stores that merely sell food (grocery,
supermarket, convenience store, gas station) are rejected unless a restaurant type is also
present. Scoring of candidates against DPH records lives in `../match.ts` (`matchScore`).

## Why field masks / billing

Google bills by the highest SKU of the fields requested. `rating` and `userRatingCount`
are in the Enterprise (higher) tier; ID/location/type fields are cheaper. The match call
therefore asks for no rating fields, and the details call asks only for what we use. Do
not widen the masks casually.

## Errors

`ProviderError` base; `ProviderConfigError` (empty key), `ProviderQuotaError` (429, or 403
with a quota/rate-limit reason), `ProviderTimeoutError` (timeoutMs or caller abort),
`ProviderSchemaError` (zod mismatch, issues summary only), `ProviderRequestError` (other
non-2xx, carries `status`). `fetchMany` maps a 404 to `status:"unavailable"` for that id;
every other error throws so the enrichment layer can mark the provider unavailable.
A `CLOSED_PERMANENTLY` place still returns `ok` (no flag on `RatingInfo`).

## Compliance

- Ratings and review counts are returned to callers and **never persisted** by this
  package. Google's terms allow storing only place IDs, plus short-lived caches.
- Google data must be shown on a Google map or with Google attribution. `RatingInfo.url`
  is the place's `googleMapsUri` for attribution and link-back.

Test fixtures under `test/fixtures/google/` are hand-authored from the public docs, not
recorded from live responses.
