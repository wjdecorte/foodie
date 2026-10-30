# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

TypeScript end to end (user choice): Next.js web app, shared Hono API package, Postgres/PostGIS, Clerk sign-in, Google Maps, deployed on Vercel. An Expo / React Native mobile app is a possible later step, so design tokens are shared packages, not web-only CSS.

## Users

Primary: the product owner and their family and friends, deciding where to eat in the northern Atlanta suburbs (Cherokee, Forsyth, Cobb counties, North Fulton cities, and Dunwoody), usually on a phone or laptop in the evening or on a weekend. A public product is a possible later step but not the first audience. Secondary: a group member who receives a shared shortlist link and weighs in without an account.

## Product Purpose

Ask Kevin helps someone choose a restaurant quickly and with numbers they trust. It shows, for each restaurant: location, cuisine, price tier, Google rating and review count, and a health-inspection score averaged from the Georgia Department of Public Health's inspections (average of up to the 5 most recent inspections in the last 24 months). Success is one confident choice, shortlisted or randomly picked, within about a minute, with every number traceable to its source.

## Positioning

The picker that puts the official Georgia health-inspection record next to Google ratings, in one set of filters, for the user's own part of Atlanta. The name comes from Kevin, who suggested the app: when you cannot decide, ask Kevin.

## Operating Context

Real DPH inspection data is read through the state portal's own data calls and refreshed in batches; Google ratings are fetched live and cached only briefly (Google terms). Users filter by area, cuisine, price, rating and health score; save restaurants to shortlists (works signed out, syncs when signed in); share a read-only shortlist link; use "Pick one for me"; and view results on a map (Google Maps, required for Google place data).

## Capabilities and Constraints

- v1 area: Cherokee, Forsyth, Cobb counties in full; North Fulton = Milton, Alpharetta, Roswell, Johns Creek, Sandy Springs; Dunwoody (DeKalb County).
- Health grade bands: A 90+, B 80-89, C 70-79, Fail below 70. No inspection on record is shown as such, never as zero.
- Yelp is out of v1 (cost and terms); Google is the only rating source. The interface must degrade gracefully when ratings are unavailable.
- Google ratings may not be stored; Google place data is shown on a Google map or with Google attribution.
- Sorting is page-local in v1 (a documented limitation).
- Undecided: palette and type direction (this record deliberately holds none), production Google caching terms before any public launch.

## Brand Commitments

- Name: "Ask Kevin" (single config constant).
- Personality chosen by the user: warm and friendly, like a recommendation from a friend. This is the only visual commitment recorded here.

## Evidence on Hand

Real health-inspection data from the DPH portal (small hand-sampled fixtures in the repo; no bulk copies). No testimonials, customers, ratings or restaurant photos exist, and none may be invented. Restaurant names and numbers shown in design work are synthetic until real data is ingested and must be labeled as such.

## Product Principles

1. Numbers first, with their source: rating, price and health grade are the focal data on every restaurant, and each links back to where it came from.
2. Decide fast: filters and "Pick one for me" get someone to a choice in a minute, without account walls.
3. Honest about gaps: missing inspections, unavailable ratings and unmatched places are shown as what they are, never as zero or guessed.
4. Friendly, never frivolous: the tone is a trusted friend's recommendation, but health information stays clear and serious.
5. One system for web and mobile: tokens and components are designed to carry over to a native app.

## Accessibility & Inclusion

WCAG 2.2 AA minimum, fully keyboard-operable filters with visible focus, no information conveyed by color alone (health grades are letter plus number), reduced-motion respected, comfortable one-handed touch targets on phones.
