# Google Places API (New) fixtures

These fixtures are **hand-authored from the public Places API (New) documentation**
(response shapes for `places:searchText` and `places/{id}`, e.g. `priceLevel` as an enum
string, `displayName` as `{text, languageCode}`, `location` as `{latitude, longitude}`).
They are **not recorded** from live responses; no API key was used. Place IDs and names
are invented. Re-verify against a real response once a key is available.

`lookup-*.json` (Place Details with the match field mask `id,displayName,formattedAddress,location,types,primaryType,businessStatus`) are likewise hand-authored.
