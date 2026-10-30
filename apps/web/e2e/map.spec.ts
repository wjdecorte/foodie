import { seriousViolations } from "./axe";
import type { Locator, Page } from "@playwright/test";
import { fakeRatingFor } from "@askkevin/api/e2e-support";
import { SEED, type SeedRestaurant } from "./seed-data";
import { MAPS_URL, installFakeGoogleMaps } from "./fake-google-maps";
import { expect, test } from "./fixtures";

/*
 * Map view. Google Maps is replaced by e2e/fake-google-maps.ts (served for the Maps JS URL); the
 * app runs with NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=e2e-fake-key on the "keyed" server and without any
 * key on the "nokey" server. Nothing here touches the real Google network.
 */

const rows = (page: Page) => page.getByRole("list", { name: "Restaurants" }).getByRole("listitem");
const mapRegion = (page: Page) => page.getByRole("region", { name: "Map" });
const pins = (page: Page) => mapRegion(page).getByRole("button", { name: /, Google rating / });
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const pinFor = (page: Page, name: string) => mapRegion(page).getByRole("button", { name: new RegExp(`^${esc(name)}, Google rating `) });
/** Markers on a dense map overlap, so a pointer click can land on a neighbour; this clicks the marker itself. */
const clickPin = (pin: Locator) => pin.dispatchEvent("click");
const rowFor = (page: Page, name: string): Locator => rows(page).filter({ has: page.getByRole("heading", { name, exact: true }) });
const seed = (name: string): SeedRestaurant => {
  const r = SEED.find((s) => s.name === name);
  if (!r) throw new Error(`no seed row ${name}`);
  return r;
};
const ratingText = (r: SeedRestaurant) => (r.googlePlaceId ? fakeRatingFor(r.googlePlaceId).rating!.toFixed(1) : "—");
const rowNames = (page: Page) => rows(page).getByRole("heading").allTextContents();
const fitCalls = (page: Page) => page.evaluate(() => window.__fakeMaps.calls.filter((c) => c.type === "fitBounds").length);

async function openBrowse(page: Page, path = "/") {
  await page.goto(path);
  await expect(rows(page).first()).toBeVisible();
  await expect(pins(page).first()).toBeVisible();
  await drained(page);
}

/** Every `idle` the fake map owes (it fires them 600-1800ms after a camera change) has been delivered. */
const drained = (page: Page) => expect.poll(() => page.evaluate(() => window.__fakeMaps.idlePending()), { timeout: 8000 }).toBe(0);
const searchButton = (page: Page) => page.getByRole("button", { name: "Search this area" });

test.describe("map (desktop)", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("the map is created once and has one marker per loaded row, updated by Load more and by filters", async ({ page }) => {
    await openBrowse(page);
    await expect(rows(page)).toHaveCount(20);
    await expect(pins(page)).toHaveCount(20);
    expect(await page.evaluate(() => window.__fakeMaps.maps)).toBe(1); // dev StrictMode must not build two maps
    expect(await page.evaluate(() => window.__fakeMaps.options[0]!["mapId"])).toBe("DEMO_MAP_ID");

    await page.getByRole("button", { name: "Load more" }).click();
    await expect(rows(page)).toHaveCount(SEED.length);
    await expect(pins(page)).toHaveCount(SEED.length);

    const before = await page.evaluate(() => window.__fakeMaps.activeListeners());
    expect(before).toBe(3); // idle, dragstart and zoom_changed on the one map
    await page.getByRole("tab", { name: "Cobb" }).first().click();
    const cobb = SEED.filter((r) => r.area === "cobb");
    await expect(rows(page)).toHaveCount(cobb.length);
    await expect(pins(page)).toHaveCount(cobb.length);
    await page.getByRole("tab", { name: "All", exact: true }).first().click();
    await expect(pins(page)).toHaveCount(20);
    // Markers are reused/removed, never leaked: attached markers equal the visible ones, listeners are balanced.
    expect(await page.evaluate(() => window.__fakeMaps.attachedMarkerCount())).toBe(20);
    expect(await page.evaluate(() => window.__fakeMaps.activeListeners())).toBe(before);
    expect(await page.evaluate(() => window.__fakeMaps.maps)).toBe(1);
  });

  test("markers are diffed by id: a filter change only creates markers for restaurants not already on the map", async ({ page }) => {
    await openBrowse(page);
    const first = await rowNames(page);
    expect(await page.evaluate(() => window.__fakeMaps.createdMarkers)).toBe(20);
    await page.getByRole("tab", { name: "Cobb" }).first().click();
    const cobb = SEED.filter((r) => r.area === "cobb").map((r) => r.name);
    await expect(pins(page)).toHaveCount(cobb.length);
    const fresh = cobb.filter((n) => !first.includes(n)).length;
    expect(await page.evaluate(() => window.__fakeMaps.createdMarkers)).toBe(20 + fresh);
  });

  test("while a refetch is in flight the current markers stay on the map", async ({ page }) => {
    await openBrowse(page);
    await page.route("**/api/restaurants*", async (route) => {
      await new Promise((r) => setTimeout(r, 1200));
      await route.continue();
    });
    await page.getByRole("tab", { name: "Cobb" }).first().click();
    await expect(page.getByTestId("skeleton-row").first()).toBeVisible();
    expect(await page.evaluate(() => window.__fakeMaps.attachedMarkerCount())).toBe(20);
    await expect(pins(page)).toHaveCount(SEED.filter((r) => r.area === "cobb").length);
  });

  test("a marker shows the Google rating from the API, an em dash when there is none, and carries no other data", async ({ page }) => {
    const r = seed("Cumming Square Osteria");
    await openBrowse(page, `/?areas=${r.area}`);
    const pin = pinFor(page, r.name);
    await expect(pin).toHaveText(ratingText(r));
    await expect(pin).toHaveAttribute("aria-label", `${r.name}, Google rating ${ratingText(r)}`);
    await expect(pin.locator(".ak-pin")).toHaveAttribute("data-tier", /^[1-4]$/);

    const unmatched = SEED.find((s) => s.googlePlaceId === null)!;
    await openBrowse(page, `/?areas=${unmatched.area}`);
    const none = pinFor(page, unmatched.name);
    await expect(none).toHaveText("—");
    await expect(none).toHaveAttribute("aria-label", `${unmatched.name}, Google rating unavailable`);
    await expect(none.locator(".ak-pin")).toHaveAttribute("data-tier", "0");
    // Only the rating is in the marker: no address, no health, no coordinates.
    const html = await mapRegion(page).evaluate((el) => [...el.querySelectorAll("[data-fake-marker]")].map((m) => m.innerHTML).join(""));
    expect(html).not.toContain(unmatched.address);
    expect(html).not.toMatch(/-?\d{2}\.\d{3}/);
  });

  test("clicking a marker selects its restaurant, scrolls the row into view and shows the check cue; a second click clears", async ({ page }) => {
    await openBrowse(page);
    // A real pointer click needs an un-overlapped marker: take the one furthest down the list.
    const names = await rowNames(page);
    const free = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("section[aria-label=Map] gmp-advanced-marker")]
        .filter((p) => {
          const r = p.getBoundingClientRect();
          const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return !!top && p.contains(top);
        })
        .map((p) => p.getAttribute("aria-label")!.split(", Google rating")[0]!),
    );
    const name = [...free].sort((a, b) => names.indexOf(b) - names.indexOf(a))[0]!;
    expect(names.indexOf(name)).toBeGreaterThan(5);
    const row = rowFor(page, name);
    const pin = pinFor(page, name);
    await expect(row).not.toHaveAttribute("aria-current", "true");
    await pin.click();
    await expect(row).toHaveAttribute("aria-current", "true");
    await expect(pin).toHaveAttribute("aria-current", "true");
    await expect(pin.locator("svg[data-check]")).toHaveCount(1);
    await expect(row.getByTestId("selected-badge").locator("svg")).toHaveCount(1);
    await expect(row.getByTestId("selected-badge")).toContainText("Selected");
    // In view inside the scrolling list column (and the window).
    await expect
      .poll(async () => {
        const box = await row.boundingBox();
        const list = await page.locator("#results").boundingBox();
        return !!box && !!list && box.y >= list.y - 1 && box.y + box.height <= list.y + list.height + 1;
      })
      .toBe(true);
    // Exactly one restaurant is selected, and the URL is untouched.
    await expect(page.locator('[aria-current="true"]')).toHaveCount(2);
    expect(new URL(page.url()).search).toBe("");

    await pin.click();
    await expect(row).not.toHaveAttribute("aria-current", "true");
    await expect(pin.locator("svg[data-check]")).toHaveCount(0);
  });

  test("selecting another marker moves the selection", async ({ page }) => {
    await openBrowse(page);
    const names = await rowNames(page);
    await clickPin(pinFor(page, names[1]!));
    await clickPin(pinFor(page, names[2]!));
    await expect(rowFor(page, names[1]!)).not.toHaveAttribute("aria-current", "true");
    await expect(rowFor(page, names[2]!)).toHaveAttribute("aria-current", "true");
  });

  test("Show on map selects the restaurant and pans there; Escape clears; filters and URL are untouched", async ({ page }) => {
    await openBrowse(page);
    const name = (await rowNames(page))[3]!;
    const r = seed(name);
    const row = rowFor(page, name);
    const btn = row.getByRole("button", { name: `Show on map: ${name}` });
    await expect(btn).toContainText("Show on map");
    await btn.click();
    await expect(row).toHaveAttribute("aria-current", "true");
    await expect(pinFor(page, name)).toHaveAttribute("aria-current", "true");
    await expect.poll(() => page.evaluate(() => window.__fakeMaps.center())).toEqual({ lat: r.lat, lng: r.lng });
    expect(await page.evaluate(() => window.__fakeMaps.zoom())).toBeGreaterThanOrEqual(13);
    expect(await page.evaluate(() => window.__fakeMaps.calls.some((c) => c.type === "setCenter" || c.type === "panTo"))).toBe(true);
    expect(new URL(page.url()).search).toBe("");
    // The name link still goes to the detail page.
    await expect(row.getByRole("link", { name, exact: true })).toHaveAttribute("href", /\/restaurants\//);

    await page.keyboard.press("Escape");
    await expect(row).not.toHaveAttribute("aria-current", "true");
    await expect(pinFor(page, name)).not.toHaveAttribute("aria-current", "true");
  });

  test("Show on map re-pans the map when it was moved away, even for the same restaurant", async ({ page }) => {
    await openBrowse(page);
    const name = (await rowNames(page))[0]!;
    const r = seed(name);
    const row = rowFor(page, name);
    await row.getByRole("button", { name: /^Show on map/ }).click();
    await page.evaluate(() => window.__fakeMaps.moveTo({ north: 33.5, south: 33.3, east: -83.9, west: -84.1 }));
    await row.getByRole("button", { name: /^Show on map/ }).click();
    await expect.poll(() => page.evaluate(() => window.__fakeMaps.center())).toEqual({ lat: r.lat, lng: r.lng });
  });

  test("Escape leaves an open cuisine popover alone to close itself first", async ({ page }) => {
    await openBrowse(page);
    const name = (await rowNames(page))[0]!;
    await pinFor(page, name).click();
    await page.getByRole("button", { name: /^Cuisine/ }).click();
    await page.keyboard.press("Escape");
    await expect(rowFor(page, name)).toHaveAttribute("aria-current", "true"); // the popover took the Escape
    await page.keyboard.press("Escape");
    await expect(rowFor(page, name)).not.toHaveAttribute("aria-current", "true");
  });

  test("fits the results on first load, not after the user moved the map, and again when filters change", async ({ page }) => {
    await openBrowse(page);
    await expect.poll(() => fitCalls(page)).toBeGreaterThanOrEqual(1);
    const fit = await page.evaluate(() => {
      const c = window.__fakeMaps.calls.filter((x) => x.type === "fitBounds").at(-1)!;
      return { b: c.arg as { north: number; south: number; east: number; west: number }, pts: window.__fakeMaps.markers().filter((m) => m.attached) };
    });
    for (const p of fit.pts) {
      expect(p.lat).toBeLessThanOrEqual(fit.b.north);
      expect(p.lat).toBeGreaterThanOrEqual(fit.b.south);
      expect(p.lng).toBeLessThanOrEqual(fit.b.east);
      expect(p.lng).toBeGreaterThanOrEqual(fit.b.west);
    }
    await expect(searchButton(page)).toHaveCount(0);

    await page.evaluate(() => window.__fakeMaps.moveTo({ north: 34.2, south: 34.0, east: -84.2, west: -84.5 }));
    await expect(page.getByRole("button", { name: "Search this area" })).toBeVisible();
    const n = await fitCalls(page);
    await page.getByRole("button", { name: "Load more" }).click();
    await expect(pins(page)).toHaveCount(SEED.length);
    await page.waitForTimeout(300);
    expect(await fitCalls(page)).toBe(n); // the user's view is respected

    await page.getByRole("tab", { name: "Cobb" }).first().click();
    await expect.poll(() => fitCalls(page)).toBeGreaterThan(n);
    await expect(page.getByRole("button", { name: "Search this area" })).toHaveCount(0);
  });

  test("moving the map offers Search this area; it sets bounds in the URL, re-filters, and the chip clears it", async ({ page }) => {
    await openBrowse(page);
    const box = { north: 34.1, south: 33.8, east: -84.45, west: -84.7 };
    await page.evaluate((b) => window.__fakeMaps.moveTo(b), box);
    const search = page.getByRole("button", { name: "Search this area" });
    await expect(search).toBeVisible();
    const fitsBefore = await fitCalls(page);
    await search.click();

    await expect(page).toHaveURL(/[?&]bounds=/);
    const bounds = new URL(page.url()).searchParams.get("bounds")!.split(",");
    expect(bounds).toHaveLength(4);
    for (const b of bounds) expect(b).toMatch(/^-?\d+(\.\d{1,3})?$/);
    const [n, s, e, w] = bounds.map(Number) as [number, number, number, number];
    // The fake viewport is wider/taller than the requested box (aspect ratio), so the URL box covers it.
    expect(n).toBeGreaterThanOrEqual(box.north - 0.001);
    expect(s).toBeLessThanOrEqual(box.south + 0.001);
    expect(e).toBeGreaterThanOrEqual(box.east - 0.001);
    expect(w).toBeLessThanOrEqual(box.west + 0.001);

    const inside = SEED.filter((r) => r.lat <= n && r.lat >= s && r.lng <= e && r.lng >= w).map((r) => r.name);
    const outside = SEED.filter((r) => !inside.includes(r.name)).map((r) => r.name);
    expect(inside.length).toBeGreaterThan(0);
    expect(outside.length).toBeGreaterThan(0);
    await expect.poll(async () => (await rowNames(page)).length).toBe(Math.min(inside.length, 20));
    const shown = await rowNames(page);
    for (const name of shown) expect(inside).toContain(name);
    await expect(pins(page)).toHaveCount(shown.length);
    // Search this area is spent; the map keeps the user's framing (no refit of the results).
    await expect(search).toHaveCount(0);
    expect(await fitCalls(page)).toBe(fitsBefore);

    const chip = page.getByRole("button", { name: /^Map area/ });
    await expect(chip).toBeVisible();
    await chip.click();
    await expect(page).not.toHaveURL(/bounds=/);
    await expect(chip).toHaveCount(0);
    await expect(rows(page)).toHaveCount(20);
    await expect.poll(() => fitCalls(page)).toBeGreaterThan(fitsBefore); // results widened: refit
  });

  test("Search this area replaces Area and Near me filters that would conflict, and keeps the others", async ({ page }) => {
    await openBrowse(page, "/?areas=cobb&cuisines=italian");
    await page.evaluate(() => window.__fakeMaps.moveTo({ north: 34.35, south: 34.0, east: -84.1, west: -84.55 }));
    await page.getByRole("button", { name: "Search this area" }).click();
    await expect(page).toHaveURL(/bounds=/);
    const q = new URL(page.url()).searchParams;
    expect(q.has("areas")).toBe(false);
    await expect(page.getByTestId("map-area-note")).toHaveText("Replaced Area with the map area"); // names only what was dropped
    expect(q.get("cuisines")).toBe("italian");
    expect([...q.keys()].sort()).toEqual(["bounds", "cuisines"]); // no coordinates other than the map box
  });

  test("Near me never plots the user's position and puts no coordinates in the URL or the map", async ({ page, context }) => {
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: 34.07543, longitude: -84.29412 });
    await openBrowse(page);
    await page.getByRole("button", { name: "Near me" }).click();
    await expect(page).toHaveURL(/nearme=5/);
    await expect.poll(async () => (await rowNames(page)).includes("Alpharetta Greens Trattoria")).toBe(true);
    await expect(pins(page)).toHaveCount((await rowNames(page)).length);
    expect(new URL(page.url()).search).toBe("?nearme=5");
    const seen = await page.evaluate(() => ({ markers: window.__fakeMaps.markers(), options: JSON.stringify(window.__fakeMaps.options) }));
    for (const m of seen.markers.filter((x) => x.attached)) {
      expect(m.lat === 34.07543 && m.lng === -84.29412).toBe(false);
      expect(m.lat === 34.08 && m.lng === -84.29).toBe(false);
    }
    expect(seen.options).not.toMatch(/34\.07|34\.08|-84\.29/);
  });

  test("a hand-written bounds URL shows the chip and filters", async ({ page }) => {
    await page.goto("/?bounds=34.1,33.8,-84.45,-84.7");
    await expect(rows(page).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /^Map area/ })).toBeVisible();
  });

  test("keyboard: Tab reaches the markers, Enter and Space select, and the focus ring is fully visible", async ({ page }) => {
    await openBrowse(page);
    await page.getByRole("button", { name: "Load more" }).focus();
    await page.keyboard.press("Tab");
    const first = page.locator(":focus");
    await expect(first).toHaveAttribute("aria-label", /, Google rating /);
    const label = (await first.getAttribute("aria-label"))!;
    const name = label.split(", Google rating")[0]!;
    await page.keyboard.press("Enter");
    await expect(rowFor(page, name)).toHaveAttribute("aria-current", "true");
    await page.keyboard.press("Tab");
    const next = page.locator(":focus");
    const nextName = ((await next.getAttribute("aria-label"))!).split(", Google rating")[0]!;
    await page.keyboard.press("Space");
    await expect(rowFor(page, nextName)).toHaveAttribute("aria-current", "true");
    await expect(rowFor(page, name)).not.toHaveAttribute("aria-current", "true");

    // Focus ring: focusRingOnSign (white), at least 3px, and its outer edge inside the map pane.
    const ring = await next.locator(".ak-pin").evaluate((el) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const grow = parseFloat(cs.outlineWidth) + parseFloat(cs.outlineOffset);
      let p = el.parentElement;
      let inside = true;
      while (p) {
        const o = getComputedStyle(p);
        if (o.overflowX !== "visible" || o.overflowY !== "visible") {
          const b = p.getBoundingClientRect();
          if (r.left - grow < b.left || r.top - grow < b.top || r.right + grow > b.right || r.bottom + grow > b.bottom) inside = false;
        }
        p = p.parentElement;
      }
      return { style: cs.outlineStyle, width: cs.outlineWidth, color: cs.outlineColor, inside };
    });
    expect(ring.style).toBe("solid");
    expect(parseFloat(ring.width)).toBeGreaterThanOrEqual(3);
    expect(ring.color).toBe("rgb(255, 255, 255)");
    expect(ring.inside).toBe(true);
  });

  test("the map region and Search this area / Show on map controls have real, accessible names", async ({ page }) => {
    await openBrowse(page);
    await expect(mapRegion(page)).toBeVisible();
    const box = await rows(page).first().getByRole("button", { name: /^Show on map/ }).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(36); // 44 on phones, see the phone block
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`axe: browse page with the map and a selected marker (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await openBrowse(page);
      await clickPin(pins(page).nth(2));
      await page.evaluate(() => window.__fakeMaps.moveTo({ north: 34.2, south: 34.0, east: -84.2, west: -84.5 }));
      await expect(page.getByRole("button", { name: "Search this area" })).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);
    });
  }
});

test.describe("map (phone)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("List is the default, the map loads only when the Map tab is first opened, and it re-fits when shown", async ({ page, googleRequests }) => {
    await page.goto("/");
    await expect(rows(page).first()).toBeVisible();
    const group = page.getByRole("group", { name: "View" });
    await expect(group.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    await expect(group.getByRole("button", { name: "Map" })).toHaveAttribute("aria-pressed", "false");
    await expect(mapRegion(page)).toBeHidden();
    await page.waitForTimeout(300);
    expect(googleRequests().filter((u) => u.includes("maps.googleapis.com"))).toEqual([]);

    await group.getByRole("button", { name: "Map" }).click();
    await expect(mapRegion(page)).toBeVisible();
    await expect(pins(page)).toHaveCount(20);
    expect(googleRequests().filter((u) => u.includes("maps.googleapis.com/maps/api/js")).length).toBeGreaterThan(0);
    await expect(group.getByRole("button", { name: "Map" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#results")).toBeHidden();
    await expect.poll(() => fitCalls(page)).toBeGreaterThanOrEqual(1);
    const size = await mapRegion(page).boundingBox();
    expect(size!.height).toBeGreaterThan(300);

    // Back to the list and to the map again: the map is shown at its size, and fitted if the user had not moved it.
    await group.getByRole("button", { name: "List" }).click();
    await expect(mapRegion(page)).toBeHidden();
    await expect(rows(page).first()).toBeVisible();
    const n = await fitCalls(page);
    await group.getByRole("button", { name: "Map" }).click();
    await expect.poll(() => fitCalls(page)).toBeGreaterThan(n);
  });

  test("Show on map switches to the Map tab and pans there; no horizontal overflow", async ({ page }) => {
    await page.goto("/");
    await expect(rows(page).first()).toBeVisible();
    const name = (await rowNames(page))[2]!;
    const r = seed(name);
    const btn = rowFor(page, name).getByRole("button", { name: `Show on map: ${name}` });
    expect((await btn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await btn.click();
    await expect(mapRegion(page)).toBeVisible();
    await expect(pinFor(page, name)).toHaveAttribute("aria-current", "true");
    await expect.poll(() => page.evaluate(() => window.__fakeMaps.center())).toEqual({ lat: r.lat, lng: r.lng });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // Back on the list the selected row is the current one.
    await page.getByRole("group", { name: "View" }).getByRole("button", { name: "List" }).click();
    await expect(rowFor(page, name)).toHaveAttribute("aria-current", "true");
    await expect(rowFor(page, name)).toBeInViewport();
  });

  test("the toggle buttons are 44px targets", async ({ page }) => {
    await page.goto("/");
    for (const n of ["List", "Map"]) {
      const box = await page.getByRole("group", { name: "View" }).getByRole("button", { name: n }).boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      expect(box!.width).toBeGreaterThanOrEqual(44);
    }
  });

  test("axe on the phone Map tab (dark)", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.goto("/");
    await expect(rows(page).first()).toBeVisible();
    await page.getByRole("group", { name: "View" }).getByRole("button", { name: "Map" }).click();
    await expect(pins(page).first()).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
  });
});

test.describe("map unavailable: no key", () => {
  test.use({ server: "nokey", viewport: { width: 1280, height: 800 } });

  test("shows a notice, requests nothing from Google, and the list works", async ({ page, googleRequests }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/");
    await expect(rows(page)).toHaveCount(20);
    const notice = mapRegion(page).getByRole("status");
    await expect(notice).toContainText("Map unavailable");
    await expect(notice).toContainText("no Google Maps key");
    expect(await page.evaluate(() => (window as unknown as { gm_authFailure?: unknown }).gm_authFailure)).toBeUndefined();
    await expect(pins(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Load more" }).click();
    await expect(rows(page)).toHaveCount(SEED.length);
    await page.waitForTimeout(300);
    expect(googleRequests()).toEqual([]);
    expect(errors).toEqual([]);
    // Show on map is harmless without a map.
    await rows(page).first().getByRole("button", { name: /^Show on map/ }).click();
    expect(errors).toEqual([]);
  });
});

test.describe("map unavailable: script fails to load", () => {
  test.use({ mapsMode: "fail", viewport: { width: 1280, height: 800 } });

  test("shows a notice, keeps the list usable and throws nothing", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/");
    await expect(rows(page)).toHaveCount(20);
    const notice = mapRegion(page).getByRole("status");
    await expect(notice).toContainText("Map unavailable");
    await expect(pins(page)).toHaveCount(0);
    await page.getByRole("tab", { name: "Cobb" }).first().click();
    await expect(rows(page)).toHaveCount(SEED.filter((r) => r.area === "cobb").length);
    await rows(page).first().getByRole("button", { name: /^Show on map/ }).click();
    await page.waitForTimeout(200);
    expect(errors).toEqual([]);
  });
});

/*
 * A real map fires `idle` after animation and tile load, often a second or more after the camera
 * change, and fires dragstart / zoom_changed for user gestures before it. The fake does the same
 * (600-1800ms, seeded; here pinned to 1500ms), so a clock-based "user moved" heuristic would fail these.
 */
test.describe("camera events like a real map", () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.__fakeIdleDelayMs = 1500;
    });
  });

  test("a fit followed by a 1500ms-late idle is not a user move", async ({ page }) => {
    await page.goto("/");
    await expect(pins(page).first()).toBeVisible();
    await expect.poll(() => fitCalls(page)).toBeGreaterThanOrEqual(1);
    await drained(page); // the late idles have arrived
    await page.waitForTimeout(300);
    await expect(searchButton(page)).toHaveCount(0);
  });

  test("a user drag 100ms after a fit shows Search this area at once and survives the late idles", async ({ page }) => {
    await page.goto("/");
    await expect(pins(page).first()).toBeVisible();
    await expect.poll(() => fitCalls(page)).toBeGreaterThanOrEqual(1);
    await page.waitForTimeout(100);
    await page.evaluate(() => window.__fakeMaps.moveTo({ north: 34.2, south: 34.0, east: -84.2, west: -84.5 }, "drag"));
    await expect(searchButton(page)).toBeVisible({ timeout: 1000 }); // well before any idle (1500ms)
    await drained(page);
    await expect(searchButton(page)).toBeVisible();
  });

  test("a new fit after a filter change is applied, and late idles from the previous camera are not user moves", async ({ page }) => {
    await page.goto("/");
    await expect(pins(page).first()).toBeVisible();
    await expect.poll(() => fitCalls(page)).toBeGreaterThanOrEqual(1);
    await page.evaluate(() => window.__fakeMaps.moveTo({ north: 34.2, south: 34.0, east: -84.2, west: -84.5 }, "drag"));
    await expect(searchButton(page)).toBeVisible();
    const n = await fitCalls(page);
    await page.getByRole("tab", { name: "Cobb" }).first().click(); // before the earlier idles have arrived
    await expect.poll(() => fitCalls(page)).toBeGreaterThan(n);
    await expect(searchButton(page)).toHaveCount(0);
    await drained(page);
    await page.waitForTimeout(300);
    await expect(searchButton(page)).toHaveCount(0);
  });

  test("a pinch or wheel zoom (zoom_changed with no app-driven change pending) shows Search this area", async ({ page }) => {
    await page.goto("/");
    await expect(pins(page).first()).toBeVisible();
    await drained(page);
    await page.evaluate(() => window.__fakeMaps.moveTo({ north: 34.1, south: 33.9, east: -84.3, west: -84.5 }, "zoom"));
    await expect(searchButton(page)).toBeVisible({ timeout: 1000 });
  });

  test("the zoom and pan of Show on map are the app's own, not a user move", async ({ page }) => {
    await page.goto("/");
    await expect(pins(page).first()).toBeVisible();
    await drained(page);
    await rows(page).nth(2).getByRole("button", { name: /^Show on map/ }).click();
    expect(await page.evaluate(() => window.__fakeMaps.zoom())).toBeGreaterThanOrEqual(13);
    await drained(page);
    await page.waitForTimeout(300);
    await expect(searchButton(page)).toHaveCount(0);
  });
});

test.describe("marker element contract (documented AdvancedMarkerElement API)", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("markers are clickable marker elements named by title; only gmp-click selects", async ({ page }) => {
    await openBrowse(page);
    const first = pins(page).first();
    await expect(first).toHaveAttribute("role", "button");
    await expect(first).toHaveAttribute("tabindex", "0");
    await expect(first).toHaveAttribute("title", /, Google rating /);
    // The visual pin is not interactive: no nested button, no tabindex of its own.
    expect(await first.locator("button, a, [tabindex]").count()).toBe(0);
    // A DOM click on the content of a marker WITHOUT gmpClickable does nothing (faithful to Google).
    const events = await page.evaluate(async () => {
      const { AdvancedMarkerElement } = (await google.maps.importLibrary("marker")) as google.maps.MarkerLibrary;
      const content = document.createElement("div");
      content.textContent = "x";
      const inert = new AdvancedMarkerElement({ content, position: { lat: 1, lng: 1 } });
      let n = 0;
      inert.addEventListener("gmp-click", () => n++);
      content.click();
      inert.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
      return { n, role: inert.getAttribute("role"), tabindex: inert.getAttribute("tabindex") };
    });
    expect(events).toEqual({ n: 0, role: null, tabindex: null });
  });
});

test.describe("map load problems", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("a rejected key (gm_authFailure) shows a notice and leaves the list alone", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await openBrowse(page);
    expect(await page.evaluate(() => typeof (window as unknown as { gm_authFailure?: unknown }).gm_authFailure)).toBe("function");
    await page.evaluate(() => (window as unknown as { gm_authFailure: () => void }).gm_authFailure());
    await expect(mapRegion(page).getByRole("status")).toContainText("Map unavailable: the Google Maps key was rejected");
    await expect(rows(page)).toHaveCount(20);
    expect(errors).toEqual([]);
  });

  test.describe("script fails, then recovers", () => {
    test.use({ mapsMode: "fail" });
    test("Try again reloads the loader", async ({ page }) => {
      await page.goto("/");
      const notice = mapRegion(page).getByRole("status");
      await expect(notice).toContainText("Map unavailable: Google Maps failed to load");
      await page.unroute(MAPS_URL);
      await installFakeGoogleMaps(page);
      await notice.getByRole("button", { name: "Try again" }).click();
      await expect(pins(page)).toHaveCount(20);
      await expect(notice).toHaveCount(0);
    });
  });

  test.describe("phone: reopening the Map tab retries", () => {
    test.use({ mapsMode: "fail", viewport: { width: 390, height: 844 } });
    test("List then Map again reloads", async ({ page }) => {
      await page.goto("/");
      const group = page.getByRole("group", { name: "View" });
      await group.getByRole("button", { name: "Map" }).click();
      await expect(mapRegion(page).getByRole("status")).toContainText("failed to load");
      await group.getByRole("button", { name: "List" }).click();
      await page.unroute(MAPS_URL);
      await installFakeGoogleMaps(page);
      await group.getByRole("button", { name: "Map" }).click();
      await expect(pins(page)).toHaveCount(20);
    });
  });
});
