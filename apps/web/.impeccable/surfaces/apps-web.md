---
version: 1
slug: "apps-web"
primary_target: "apps/web"
related_targets: []
---

# Surface brief: Ask Kevin web app (Operate)

Scope and visitor mode: the whole web app (browse, restaurant detail, shortlist, pick, shared list). Mode: Operate. The visitor completes a task: choose a restaurant fast.

Audience, job, task: family and friends in north metro Atlanta on a phone or laptop, evenings and weekends; filter, compare numbers, shortlist, pick one. Proof/content: real DPH inspection averages and Google ratings (synthetic names until real data is ingested). Constraints: WCAG 2.2 AA, Google data on a Google map, Yelp out of v1, tokens shared with a future Expo app.

Unresolved decisions: exact hex values and font files (set in the tokens task and verified by contrast tests); DESIGN.md is written at finish by the documenter from the built UI.

## Direction contract

THESIS: Every restaurant is a roadside exit panel: distance on top, the numbers in a bordered box. The app refuses the generic card grid of rounded photo tiles and the cream-and-terracotta food-app default.

OWN-WORLD: Georgia interstate signage. Green guide-sign header, blue service-panel rows with a thin inset white border, retroreflective white and near-black neutrals, one reflective yellow reserved for warnings and selection. A highway-gothic-derived sans (Overpass) at one family, tabular numerals, mile-marker distance badges, exit-number tabs, route-shield and warning-diamond shapes for status. Recognizable with all content removed: green header band, blue bordered panels, white inset keylines.

STORY: A first-time visitor understands within seconds that this lists nearby restaurants with a Google rating, a price tier and an official health grade, believes the numbers because each shows its source, and acts by filtering, saving or tapping Pick one for me.

FIRST VIEWPORT: Desktop: a green guide header across the top carrying the Ask Kevin wordmark, the area tabs and a running "span in view" line; a blue filter strip of standard chips and selects beneath it; left, a column of service-panel rows (name and cuisine, mile-marker distance badge, then a bordered stat box with rating, price tier and health grade); right, the Google map with exit-style markers. Phone: the same header collapsed to wordmark and menu, filters in a sheet opened by one button, list first with a List/Map toggle, Pick one for me as a persistent thumb-reach button. Primary action: Pick one for me, top right of the list column.

FORM: Exit Services Panel, IMPECCABLE'S PICK (card 1 of my grounded list); seed:764017b91688032e.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
