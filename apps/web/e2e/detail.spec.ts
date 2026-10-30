import { seriousViolations } from "./axe";
import type { APIRequestContext, Page } from "@playwright/test";
import { fakeRatingFor } from "@askkevin/api/e2e-support";
import { SEED, averageOf, gradeOf, priceOf, type SeedRestaurant } from "./seed-data";
import { expect, test } from "./fixtures";

/*
 * Restaurant detail page (/restaurants/<id>). Data is the seeded PostGIS fixture served through the
 * real API with the deterministic fake Google provider; Google Maps is the fake stub. Variants the
 * seed cannot express (stale record, inspections outside the window, API failure, unavailable
 * ratings) intercept the detail endpoint.
 */

const DAY = 86_400_000;
const seed = (name: string): SeedRestaurant => {
  const r = SEED.find((s) => s.name === name);
  if (!r) throw new Error(`no seed row ${name}`);
  return r;
};
const avgText = (r: SeedRestaurant) => String(Math.round(averageOf(r)! * 10) / 10);
const one = (n: number) => n.toLocaleString("en-US");
const isoDaysAgo = (days: number) => new Date(Date.now() - days * DAY).toISOString().slice(0, 10);

const idCache = new Map<string, string>();
async function idOf(request: APIRequestContext, name: string): Promise<string> {
  const hit = idCache.get(name);
  if (hit) return hit;
  const r = seed(name);
  const res = await request.get(`/api/restaurants?areas=${r.area}`);
  const body = (await res.json()) as { items: { establishment: { id: string; name: string } }[] };
  for (const it of body.items) idCache.set(it.establishment.name, it.establishment.id);
  const id = idCache.get(name);
  if (!id) throw new Error(`no API row for ${name}`);
  return id;
}

async function openDetail(page: Page, request: APIRequestContext, name: string): Promise<string> {
  const id = await idOf(request, name);
  await page.goto(`/restaurants/${id}`);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  return id;
}

const health = (page: Page) => page.getByTestId("detail-health");
const google = (page: Page) => page.getByTestId("detail-google");
const history = (page: Page) => page.getByTestId("detail-history");
const table = (page: Page) => page.getByRole("table", { name: /^Inspection history/ });
const tableRows = (page: Page) => table(page).locator("tbody tr");

/** Rewrites the detail response (and leaves the list API alone). */
async function patchDetail(page: Page, id: string, // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the patched body is an arbitrary API payload
  patch: (body: Record<string, any>) => void): Promise<void> {
  await page.route(`**/api/restaurants/${id}`, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    patch(body);
    await route.fulfill({ response: res, json: body });
  });
}

test.describe("detail page (desktop)", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("shows name, cuisine, price, address, rating, health, latest inspection and the official record", async ({ page, request }) => {
    const r = seed("Cumming Square Osteria");
    const g = fakeRatingFor(r.googlePlaceId!);
    await openDetail(page, request, r.name);

    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("main")).toBeVisible();
    await expect(page).toHaveTitle(`${r.name} – Ask Kevin`);
    await expect(page.getByTestId("cuisine-tag")).toHaveText(["Italian"]);
    await expect(page.getByTestId("price").locator("[data-filled]")).toHaveText("$".repeat(priceOf(r)!));
    await expect(page.getByTestId("address")).toHaveText(`${r.address}, ${r.city}`);

    const maps = page.getByRole("link", { name: /^Open in Google Maps/ });
    await expect(maps).toHaveAttribute("href", g.url);
    await expect(maps).toHaveAttribute("target", "_blank");
    await expect(maps).toHaveAttribute("rel", "noopener noreferrer");

    // Google block: rating, count, attribution link.
    await expect(google(page).getByRole("heading", { level: 2, name: "Google rating" })).toBeVisible();
    await expect(google(page).getByTestId("rating")).toHaveText(g.rating!.toFixed(1));
    await expect(google(page).getByTestId("review-count")).toHaveText(`(${one(g.reviewCount!)})`);
    const link = google(page).getByTestId("google-link");
    await expect(link).toHaveAttribute("href", g.url);
    await expect(link).toContainText("Google");
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");

    // Health block: letter + shape + number, the basis, the latest inspection, the official record.
    await expect(health(page).getByRole("heading", { level: 2, name: "Health" })).toBeVisible();
    const h = health(page).getByTestId("health");
    await expect(h).toContainText(`Health grade ${gradeOf(r)}, average ${avgText(r)}`);
    await expect(health(page).getByTestId("health-number")).toHaveText(avgText(r));
    await expect(h.locator("svg[data-grade-shape]")).toHaveAttribute("data-grade-shape", "circle");
    await expect(h.locator("svg[data-grade-shape] text")).toHaveText("A");
    await expect(health(page)).toContainText(`Average of ${r.scores.length} inspections in the last 24 months`);
    await expect(health(page)).toContainText(new RegExp(`Latest inspection \\d{4}-\\d{2}-\\d{2}, score ${r.scores[0]}(?!\\d)`));
    const official = health(page).getByRole("link", { name: /^Official record/ });
    await expect(official).toHaveAttribute("href", "https://ga.healthinspections.us/stateofgeorgia/");
    await expect(official).toHaveAttribute("target", "_blank");
    await expect(official).toHaveAttribute("rel", "noopener noreferrer");
    // The health slot has no hidden disclosure here: everything is on the page.
    await expect(health(page).locator("details, summary")).toHaveCount(0);
  });

  test("lists every stored inspection, newest first, with exact scores, dates and grades", async ({ page, request }) => {
    const r = seed("Cumming Square Osteria");
    await openDetail(page, request, r.name);
    await expect(history(page).getByRole("heading", { level: 2, name: "Inspection history" })).toBeVisible();
    await expect(table(page).locator("thead th")).toHaveText(["Date", "Score", "Grade"]);
    await expect(tableRows(page)).toHaveCount(r.scores.length);
    const cells = await tableRows(page).evaluateAll((trs) =>
      trs.map((tr) => ({ date: tr.querySelector("th")!.textContent!, score: tr.querySelectorAll("td")[0]!.textContent!, grade: tr.querySelectorAll("td")[1]!.textContent! })),
    );
    expect(cells.map((c) => c.score.replace(/\D/g, ""))).toEqual(r.scores.map(String));
    expect(cells.map((c) => c.grade.trim().slice(-1))).toEqual(r.scores.map((s) => (s >= 90 ? "A" : s >= 80 ? "B" : s >= 70 ? "C" : "F")));
    const dates = cells.map((c) => c.date.match(/\d{4}-\d{2}-\d{2}/)![0]);
    expect(dates).toEqual([...dates].sort().reverse());
    // The seed puts inspection j at 45 + 110 j days back; allow one day for a midnight rollover.
    dates.forEach((d, j) => {
      const diff = Math.abs(new Date(d).getTime() - new Date(isoDaysAgo(45 + j * 110)).getTime());
      expect(diff).toBeLessThanOrEqual(DAY);
    });
    // Grade cue per row: shape + letter.
    await expect(tableRows(page).first().locator("svg[data-grade-shape]")).toHaveAttribute("data-grade-shape", "circle");
    // All seeded inspections are inside the window: nothing is labelled.
    await expect(page.getByTestId("outside-window")).toHaveCount(0);
  });

  test("inspections older than 24 months are listed and labelled in text", async ({ page, request }) => {
    const r = seed("Cumming Square Osteria");
    const id = await idOf(request, r.name);
    await patchDetail(page, id, (b) => {
      b["inspections"].push({ id: "old-1", inspectedOn: "2021-03-02", score: 77 }, { id: "old-2", inspectedOn: "2019-11-20", score: 64 });
    });
    await page.goto(`/restaurants/${id}`);
    await expect(tableRows(page)).toHaveCount(r.scores.length + 2);
    const old = tableRows(page).filter({ has: page.getByTestId("outside-window") });
    await expect(old).toHaveCount(2);
    await expect(old.nth(0)).toContainText("2021-03-02");
    await expect(old.nth(0)).toContainText(/Not in the average/);
    await expect(old.nth(0).locator("td").first()).toHaveText("77");
    await expect(old.nth(1)).toContainText("2019-11-20");
    await expect(old.nth(1).locator("svg[data-grade-shape]")).toHaveAttribute("data-grade-shape", "warning-diamond");
    // The average is still the API's number, not recomputed from the old rows.
    await expect(health(page).getByTestId("health-number")).toHaveText(avgText(r));
  });

  test("a stale record says so and still shows the history table", async ({ page, request }) => {
    const r = seed("Cumming Square Osteria");
    const id = await idOf(request, r.name);
    await patchDetail(page, id, (b) => {
      b["item"].health = { average: null, grade: null, count: 0, latestOn: "2022-01-05", latestScore: 88 };
      b["inspections"] = [
        { id: "s1", inspectedOn: "2022-01-05", score: 88 },
        { id: "s2", inspectedOn: "2021-05-01", score: 91 },
      ];
    });
    await page.goto(`/restaurants/${id}`);
    const h = page.getByTestId("health");
    await expect(h).toHaveAttribute("data-state", "stale");
    await expect(h).toContainText("No inspection in the last 24 months");
    await expect(page.getByTestId("health-number")).toHaveCount(0);
    await expect(health(page)).toContainText("Latest inspection 2022-01-05, score 88");
    await expect(tableRows(page)).toHaveCount(2);
    await expect(page.getByTestId("outside-window")).toHaveCount(2);
    await expect(history(page)).not.toContainText("No inspection on record");
  });

  test("a restaurant with no inspection shows exactly 'No inspection on record', no table and no number", async ({ page, request }) => {
    for (const name of ["Windward Pizza Company", "Ball Ground Biscuit Co."]) {
      await openDetail(page, request, name);
      const h = page.getByTestId("health");
      await expect(h).toHaveText("No inspection on record");
      await expect(h).toHaveAttribute("data-state", "none");
      await expect(h.locator("svg[data-grade-shape]")).toHaveAttribute("data-grade-shape", "dashed-circle");
      await expect(page.getByTestId("health-number")).toHaveCount(0);
      await expect(table(page)).toHaveCount(0);
      await expect(page.getByRole("table")).toHaveCount(0);
      await expect(history(page)).toContainText("No inspection on record");
      await expect(health(page)).not.toContainText("Latest inspection");
      await expect(page.getByRole("main")).not.toContainText(/NaN|undefined|null/);
    }
  });

  test("an unmatched place keeps the page: quiet rating and price states, no Google links", async ({ page, request }) => {
    await openDetail(page, request, "Ball Ground Biscuit Co.");
    await expect(google(page).getByTestId("rating-state")).toHaveText("Ratings unavailable");
    await expect(page.getByTestId("price-state")).toHaveAttribute("data-state", "unavailable");
    await expect(page.getByTestId("google-link")).toHaveCount(0);
    await expect(page.getByRole("link", { name: /^Open in Google Maps/ })).toHaveCount(0);
    await expect(page.getByTestId("cuisine-tag")).toHaveCount(0);
  });

  test("a Fail average shows the warning-diamond with the letter and the number", async ({ page, request }) => {
    const r = seed("Austell Road Tacos");
    expect(gradeOf(r)).toBe("F");
    await openDetail(page, request, r.name);
    const h = page.getByTestId("health");
    await expect(h.locator("svg[data-grade-shape]")).toHaveAttribute("data-grade-shape", "warning-diamond");
    await expect(h.locator("svg[data-grade-shape] text")).toHaveText("F");
    await expect(page.getByTestId("health-number")).toHaveText("68");
    await expect(h).toContainText("Health grade F, average 68");
    await expect(tableRows(page).first().locator("svg[data-grade-shape]")).toHaveAttribute("data-grade-shape", "warning-diamond");
  });

  test("unavailable ratings (API) keep the page intact", async ({ page, request }) => {
    const r = seed("Cumming Square Osteria");
    const id = await idOf(request, r.name);
    await patchDetail(page, id, (b) => {
      b["item"].google = { ...b["item"].google, status: "unavailable", rating: null, reviewCount: null, priceTier: null, cuisines: [] };
    });
    await page.goto(`/restaurants/${id}`);
    await expect(page.getByRole("heading", { level: 1, name: r.name })).toBeVisible();
    await expect(google(page).getByTestId("rating-state")).toHaveText("Ratings unavailable");
    await expect(page.getByTestId("price-state")).toHaveAttribute("data-state", "unavailable");
    await expect(health(page)).toContainText(`Health grade A, average ${avgText(r)}`);
    await expect(tableRows(page)).toHaveCount(r.scores.length);
    await expect(page.getByTestId("detail-map")).toBeVisible();
  });

  test("an ok rating with no value says Not rated yet", async ({ page, request }) => {
    const r = seed("Cumming Square Osteria");
    const id = await idOf(request, r.name);
    await patchDetail(page, id, (b) => {
      b["item"].google = { ...b["item"].google, rating: null, reviewCount: null };
    });
    await page.goto(`/restaurants/${id}`);
    await expect(google(page).getByTestId("rating-state")).toHaveText("Not rated yet");
    await expect(google(page).getByTestId("google-link")).toBeVisible();
  });

  test("a server error shows a message and Retry, which loads the page", async ({ page, request }) => {
    const r = seed("Cumming Square Osteria");
    const id = await idOf(request, r.name);
    let fail = true;
    await page.route(`**/api/restaurants/${id}`, (route) => (fail ? route.fulfill({ status: 500, json: { error: "internal" } }) : route.continue()));
    await page.goto(`/restaurants/${id}`);
    await expect(page.getByTestId("error-state")).toContainText("Could not load this restaurant");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("link", { name: "Back to results" })).toBeVisible();
    fail = false;
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(page.getByRole("heading", { level: 1, name: r.name })).toBeVisible();
    await expect(page.getByTestId("error-state")).toHaveCount(0);
  });

  test("a network failure is the same error state", async ({ page, request }) => {
    const id = await idOf(request, "Cumming Square Osteria");
    await page.route(`**/api/restaurants/${id}`, (route) => route.abort("failed"));
    await page.goto(`/restaurants/${id}`);
    await expect(page.getByTestId("error-state")).toContainText("Could not load this restaurant");
    await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
  });

  for (const [label, path] of [
    ["an unknown id", "/restaurants/00000000-0000-4000-8000-000000000000"],
    ["a malformed id", "/restaurants/not-a-uuid"],
    ["an encoded junk id", "/restaurants/%20"],
  ] as const) {
    test(`${label} shows 'Restaurant not found' with a working link back, noindex`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1, name: "Restaurant not found" })).toBeVisible();
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(page).toHaveTitle("Restaurant not found – Ask Kevin");
      await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(1);
      await expect(page.getByRole("table")).toHaveCount(0);
      const back = page.getByRole("main").getByRole("link", { name: "Back to results" });
      await expect(back).toHaveAttribute("href", "/");
      await back.click();
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByRole("list", { name: "Restaurants" }).getByRole("listitem").first()).toBeVisible();
    });
  }

  test("the title is static while loading, then the restaurant name", async ({ page, request }) => {
    const r = seed("Cumming Square Osteria");
    const id = await idOf(request, r.name);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((res) => (release = res));
    await page.route(`**/api/restaurants/${id}`, async (route) => {
      await gate;
      await route.continue();
    });
    await page.goto(`/restaurants/${id}`);
    await expect(page.getByTestId("detail-skeleton")).toBeVisible();
    await expect(page).toHaveTitle("Restaurant – Ask Kevin");
    release();
    await expect(page).toHaveTitle(`${r.name} – Ask Kevin`);
  });

  test("the wordmark in the header links home", async ({ page, request }) => {
    await openDetail(page, request, "Cumming Square Osteria");
    const mark = page.getByRole("banner").getByRole("link", { name: "Ask Kevin" });
    await expect(mark).toHaveAttribute("href", "/");
  });

  test("the Save control is in place and the Share slot (Task 20) exists and renders nothing yet", async ({ page, request }) => {
    await openDetail(page, request, "Cumming Square Osteria");
    await expect(page.locator('[data-slot="save"]').getByRole("button", { name: "Save Cumming Square Osteria to shortlist" })).toBeVisible();
    const share = page.locator('[data-slot="share"]');
    await expect(share).toHaveCount(1);
    await expect(share).toBeEmpty();
  });
});

test.describe("navigation", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("a row name opens the detail page and Back to results restores the same filters", async ({ page }) => {
    await page.goto("/?areas=cobb&minGrade=B");
    const list = page.getByRole("list", { name: "Restaurants" }).getByRole("listitem");
    await expect(list.first()).toBeVisible();
    const before = await list.getByRole("heading").allTextContents();
    expect(before.length).toBeGreaterThan(1);
    const target = before[1]!.trim();
    await list.getByRole("heading", { name: target, exact: true }).getByRole("link").click();
    await expect(page).toHaveURL(/\/restaurants\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { level: 1, name: target })).toBeVisible();

    const back = page.getByRole("main").getByRole("link", { name: "Back to results" });
    await expect(back).toHaveAttribute("href", "/?areas=cobb&minGrade=B");
    await back.click();
    await expect(page).toHaveURL(/\/\?areas=cobb&minGrade=B$/);
    await expect(list.first()).toBeVisible();
    expect((await list.getByRole("heading").allTextContents()).map((s) => s.trim())).toEqual(before.map((s) => s.trim()));
    await expect(page.getByRole("tab", { name: "Cobb" }).first()).toHaveAttribute("aria-selected", "true");

    // It was a history step back, not a new entry: Forward returns to the detail page.
    await page.goForward();
    await expect(page.getByRole("heading", { level: 1, name: target })).toBeVisible();
  });

  test("opened directly, Back to results is a plain link to the browse page", async ({ page, request }) => {
    await openDetail(page, request, "Cumming Square Osteria");
    const back = page.getByRole("main").getByRole("link", { name: "Back to results" });
    await expect(back).toHaveAttribute("href", "/");
    await back.click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("list", { name: "Restaurants" }).getByRole("listitem").first()).toBeVisible();
  });
});

test.describe("location map", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("one exit-style marker with the Google rating, no selection, no list, no trap", async ({ page, request }) => {
    const r = seed("Cumming Square Osteria");
    const g = fakeRatingFor(r.googlePlaceId!);
    await openDetail(page, request, r.name);
    const map = page.getByRole("region", { name: "Location map" });
    await expect(map).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__fakeMaps.attachedMarkerCount())).toBe(1);
    const markers = await page.evaluate(() => window.__fakeMaps.markers());
    expect(markers).toHaveLength(1);
    expect(markers[0]).toMatchObject({ text: g.rating!.toFixed(1), attached: true });
    expect(markers[0]!.lat).toBeCloseTo(r.lat, 4);
    expect(markers[0]!.lng).toBeCloseTo(r.lng, 4);
    expect(await page.evaluate(() => window.__fakeMaps.maps)).toBe(1);
    expect(await page.evaluate(() => window.__fakeMaps.createdMarkers)).toBe(1);
    // Not interactive: no button role, no tab stop, nothing selectable.
    await expect(map.getByRole("button")).toHaveCount(0);
    await expect(map.locator("[tabindex]")).toHaveCount(0);
    await expect(map.locator(".ak-pin[data-selected='true']")).toHaveCount(0);
    await expect(page.getByTestId("restaurant-row")).toHaveCount(0);
    await expect(map.getByText("Map unavailable")).toHaveCount(0);
    // Centred on the restaurant.
    const c = await page.evaluate(() => window.__fakeMaps.center());
    expect(c.lat).toBeCloseTo(r.lat, 3);
    expect(c.lng).toBeCloseTo(r.lng, 3);
  });

  test("a restaurant without a Google rating still gets a marker, with the dash", async ({ page, request }) => {
    await openDetail(page, request, "Ball Ground Biscuit Co.");
    await expect.poll(() => page.evaluate(() => window.__fakeMaps.attachedMarkerCount())).toBe(1);
    expect((await page.evaluate(() => window.__fakeMaps.markers()))[0]!.text).toBe("—");
  });
});

test.describe("location map: load failure", () => {
  test.use({ viewport: { width: 1280, height: 800 }, mapsMode: "fail" });

  test("shows the notice and Try again; the rest of the page works; keyboard flow reaches it in order", async ({ page, request, googleRequests }) => {
    const r = seed("Cumming Square Osteria");
    await openDetail(page, request, r.name);
    const map = page.getByTestId("detail-map");
    await expect(map.getByRole("status")).toContainText("Map unavailable");
    await expect(map.getByRole("status")).toContainText("Google Maps failed to load");
    const retry = map.getByRole("button", { name: "Try again" });
    await expect(retry).toBeVisible();
    await expect(health(page)).toContainText(`Health grade A`);
    await expect(tableRows(page)).toHaveCount(r.scores.length);

    // Logical keyboard flow: the header panel (Open in Google Maps, Save), then the health record, Google, the map's retry, then out of the page content.
    const names = async () =>
      page.evaluate(() => {
        const a = document.activeElement as HTMLElement;
        return (a.getAttribute("aria-label") ?? a.textContent ?? "").replace(/\s+/g, " ").trim();
      });
    await page.getByRole("link", { name: /^Open in Google Maps/ }).focus();
    const order: string[] = [];
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press("Tab");
      order.push(await names());
    }
    expect(order[0]).toBe(`Save ${r.name} to shortlist`);
    expect(order[1]).toMatch(/^Official record/);
    expect(order[2]).toMatch(/^Google/);
    expect(order[3]).toBe("Try again");
    await page.keyboard.press("Tab");
    // Nothing traps: the next stop is not inside the map section.
    expect(await page.evaluate(() => !!document.activeElement?.closest('[data-testid="detail-map"]'))).toBe(false);

    const before = googleRequests().length;
    await retry.click();
    await expect.poll(() => googleRequests().length).toBeGreaterThan(before);
  });
});

test.describe("location map: no key", () => {
  test.use({ server: "nokey", viewport: { width: 1280, height: 800 } });

  test("quiet notice, zero Google requests, page works", async ({ page, request, googleRequests }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await openDetail(page, request, "Cumming Square Osteria");
    const notice = page.getByTestId("detail-map").getByRole("status");
    await expect(notice).toContainText("Map unavailable");
    await expect(notice).toContainText("no Google Maps key");
    await expect(page.getByTestId("detail-map").getByRole("button")).toHaveCount(0);
    await expect(tableRows(page).first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(googleRequests()).toEqual([]);
    expect(errors).toEqual([]);
  });
});

/** Page-absolute top of every block, once two consecutive reads agree (styles applied, nothing moving). */
async function settledTops(page: Page, blocks: readonly string[]): Promise<Record<string, number>> {
  const read = () =>
    page.evaluate(
      (names) => Object.fromEntries(names.map((n) => [n, document.querySelector(`[data-block="${n}"]`)?.getBoundingClientRect().top ?? -1])),
      blocks as string[],
    );
  let last = JSON.stringify(await read());
  await expect
    .poll(async () => {
      const next = JSON.stringify(await read());
      const stable = next === last && !next.includes("-1");
      last = next;
      return stable;
    })
    .toBe(true);
  return JSON.parse(last) as Record<string, number>;
}

const BLOCKS = ["health", "google", "map", "history"] as const;
const LONG_ADDRESS = "1200 Northpoint Parkway Suite 400, Building C, Old Mill Commons";
for (const vp of [
  { w: 390, h: 844 },
  { w: 1280, h: 800 },
] as const) {
  test.describe(`stable layout at ${vp.w}px`, () => {
    test.use({ viewport: { width: vp.w, height: vp.h } });

    type State = { label: string; name: string; patch?: (b: Record<string, any>) => void; bound?: number }; // eslint-disable-line @typescript-eslint/no-explicit-any
    const states: State[] = [
      { label: "graded", name: "Cumming Square Osteria" },
      { label: "Fail", name: "Austell Road Tacos" },
      { label: "no inspection", name: "Windward Pizza Company" },
      { label: "no Google URL (unmatched)", name: "Ball Ground Biscuit Co." },
      { label: "name that wraps on phone", name: "Chamblee Dunwoody Indian Kitchen" },
      {
        label: "stale",
        name: "Cumming Square Osteria",
        patch: (b) => {
          b["item"].health = { average: null, grade: null, count: 0, latestOn: "2022-01-05", latestScore: 88 };
          b["inspections"] = [{ id: "s1", inspectedOn: "2022-01-05", score: 88 }];
        },
      },
      {
        label: "address that wraps (short name)",
        name: "Cobb Parkway Thai",
        patch: (b) => {
          b["item"].establishment.address = LONG_ADDRESS;
        },
      },
      {
        label: "no Google URL on an ok rating",
        name: "Cumming Square Osteria",
        patch: (b) => {
          b["item"].google.url = "";
        },
      },
    ];

    test("every block starts where the skeleton put it, for every state", async ({ page, request }) => {
      const first = await idOf(request, "Cumming Square Osteria");
      let release: () => void = () => undefined;
      const gate = new Promise<void>((res) => (release = res));
      await page.route(`**/api/restaurants/${first}`, async (route) => {
        await gate;
        await route.continue();
      });
      await page.goto(`/restaurants/${first}`);
      await expect(page.getByTestId("detail-skeleton")).toBeVisible();
      const skeleton = await settledTops(page, BLOCKS);
      release();
      await page.unroute(`**/api/restaurants/${first}`);

      for (const st of states) {
        const id = await idOf(request, st.name);
        if (st.patch) await patchDetail(page, id, st.patch);
        await page.goto(`/restaurants/${id}`);
        await expect(page.getByRole("heading", { level: 1, name: st.name })).toBeVisible();
        const loaded = await settledTops(page, BLOCKS);
        for (const b of BLOCKS) expect(Math.abs(loaded[b]! - skeleton[b]!), `${st.label}: ${b}`).toBeLessThanOrEqual(2);
        await page.unroute(`**/api/restaurants/${id}`);
      }
    });

    test("a three-line name is the one unavoidable shift; it stays bounded by the extra lines", async ({ page, request }) => {
      const id = await idOf(request, "Cumming Square Osteria");
      const skeleton = await (async () => {
        let release: () => void = () => undefined;
        const gate = new Promise<void>((res) => (release = res));
        await page.route(`**/api/restaurants/${id}`, async (route) => {
          await gate;
          await route.continue();
        });
        await page.goto(`/restaurants/${id}`);
        await expect(page.getByTestId("detail-skeleton")).toBeVisible();
        const t = await settledTops(page, BLOCKS);
        release();
        await page.unroute(`**/api/restaurants/${id}`);
        return t;
      })();
      await patchDetail(page, id, (b) => {
        b["item"].establishment.name = "The Original Cumming Square Osteria and Wood Fired Pizzeria & Wine Bar Annex";
      });
      await page.goto(`/restaurants/${id}`);
      await expect(page.getByRole("heading", { level: 1 })).toContainText("Wood Fired");
      const loaded = await settledTops(page, BLOCKS);
      const lines = await page.locator("h1").evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
      const shift = loaded["health"]! - skeleton["health"]!;
      expect(shift).toBeGreaterThanOrEqual(0);
      expect(shift).toBeLessThanOrEqual(Math.max(0, lines - (vp.w >= 1024 ? 1 : 2)) * 40);
    });

    test("cumulative layout shift is near zero when the skeleton is replaced", async ({ page, request }) => {
      const id = await idOf(request, "Cumming Square Osteria");
      await page.addInitScript(() => {
        const w = window as unknown as { __cls: number };
        w.__cls = 0;
        new PerformanceObserver((list) => {
          for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) w.__cls += e.value;
        }).observe({ type: "layout-shift", buffered: true });
      });
      let release: () => void = () => undefined;
      const gate = new Promise<void>((res) => (release = res));
      await page.route(`**/api/restaurants/${id}`, async (route) => {
        await gate;
        await route.continue();
      });
      await page.goto(`/restaurants/${id}`);
      await expect(page.getByTestId("detail-skeleton")).toBeVisible();
      await settledTops(page, BLOCKS);
      const before = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
      release();
      await expect(page.getByRole("heading", { level: 1, name: "Cumming Square Osteria" })).toBeVisible();
      await expect.poll(() => page.evaluate(() => window.__fakeMaps.attachedMarkerCount())).toBe(1);
      await settledTops(page, BLOCKS);
      const after = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
      expect(after - before).toBeLessThan(0.02);
    });
  });
}

test.describe("detail page (phone)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("blocks stack, nothing overflows, targets are 44px", async ({ page, request }) => {
    await openDetail(page, request, "Cumming Square Osteria");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    const h = (await health(page).boundingBox())!;
    const g = (await google(page).boundingBox())!;
    expect(g.y).toBeGreaterThanOrEqual(h.y + h.height - 1); // stacked, not side by side
    for (const loc of [
      page.getByRole("link", { name: /^Back to results/ }),
      page.getByRole("link", { name: /^Open in Google Maps/ }),
      health(page).getByRole("link", { name: /^Official record/ }),
      google(page).getByTestId("google-link"),
    ]) {
      expect(await loc.evaluate((el) => el.getBoundingClientRect().height), (await loc.textContent()) ?? "").toBeGreaterThanOrEqual(44);
    }
    // The table is readable without a sideways page scroll.
    const t = (await table(page).boundingBox())!;
    expect(t.x + t.width).toBeLessThanOrEqual(390);
  });

  test("the long name wraps instead of overflowing", async ({ page, request }) => {
    await openDetail(page, request, "Chamblee Dunwoody Indian Kitchen");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
});

test.describe("detail page (desktop layout)", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("health and Google sit side by side below the header block, then the map, then the history", async ({ page, request }) => {
    await openDetail(page, request, "Cumming Square Osteria");
    const box = async (id: string) => (await page.getByTestId(id).boundingBox())!;
    const head = await box("detail-head");
    const h = await box("detail-health");
    const g = await box("detail-google");
    const m = await box("detail-map");
    const hi = await box("detail-history");
    expect(Math.abs(h.y - g.y)).toBeLessThanOrEqual(1);
    expect(g.x).toBeGreaterThan(h.x + h.width - 1);
    expect(h.y).toBeGreaterThanOrEqual(head.y + head.height);
    expect(m.y).toBeGreaterThanOrEqual(h.y + h.height);
    expect(hi.y).toBeGreaterThanOrEqual(m.y + m.height);
  });

  test("keyboard focus is visible and its ring is not clipped by any ancestor", async ({ page, request }) => {
    await openDetail(page, request, "Cumming Square Osteria");
    const targets = [
      page.getByRole("link", { name: "Back to results" }),
      page.getByRole("link", { name: /^Open in Google Maps/ }),
      health(page).getByRole("link", { name: /^Official record/ }),
      google(page).getByTestId("google-link"),
    ];
    for (const t of targets) {
      await t.focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      const info = await t.evaluate((el) => {
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        const ring = 3 + 2; // outline width + offset
        const clipped: string[] = [];
        for (let p = el.parentElement; p; p = p.parentElement) {
          const o = getComputedStyle(p);
          if (o.overflow === "visible" && o.overflowX === "visible" && o.overflowY === "visible") continue;
          const b = p.getBoundingClientRect();
          if (r.left - ring < b.left || r.right + ring > b.right || r.top - ring < b.top || r.bottom + ring > b.bottom) clipped.push(p.tagName + "." + p.className);
        }
        return { outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth, clipped };
      });
      expect(info.outlineStyle, (await t.textContent()) ?? "").toBe("solid");
      expect(info.outlineWidth).toBe("3px");
      expect(info.clipped).toEqual([]);
    }
  });
});

for (const scheme of ["light", "dark"] as const) {
  test.describe(`axe (${scheme})`, () => {
    test.use({ viewport: { width: 1280, height: 800 } });

    test("detail pages: graded, no-inspection, Fail, stale and old rows", async ({ page, request }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      for (const name of ["Cumming Square Osteria", "Windward Pizza Company", "Ball Ground Biscuit Co.", "Austell Road Tacos"]) {
        await openDetail(page, request, name);
        await expect.poll(() => page.evaluate(() => window.__fakeMaps.attachedMarkerCount())).toBe(1);
        expect(await seriousViolations(page), name).toEqual([]);
      }
      const id = await idOf(request, "Cumming Square Osteria");
      await patchDetail(page, id, (b) => {
        b["inspections"].push({ id: "old-1", inspectedOn: "2019-11-20", score: 64 });
      });
      await page.goto(`/restaurants/${id}`);
      await expect(page.getByTestId("outside-window")).toHaveCount(1);
      expect(await seriousViolations(page)).toEqual([]);
    });

    test("not-found and error states", async ({ page, request }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await page.goto("/restaurants/not-a-uuid");
      await expect(page.getByRole("heading", { name: "Restaurant not found" })).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);
      const id = await idOf(request, "Cumming Square Osteria");
      await page.route(`**/api/restaurants/${id}`, (route) => route.fulfill({ status: 500, json: { error: "internal" } }));
      await page.goto(`/restaurants/${id}`);
      await expect(page.getByTestId("error-state")).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);
    });

    test("the map failure notice with Try again", async ({ page, request }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await page.route("https://maps.googleapis.com/**", (route) => route.abort("failed")); // registered last, so it wins over the fake
      await openDetail(page, request, "Cumming Square Osteria");
      expect(await seriousViolations(page)).toEqual([]);
    });
  });
}
