import { seriousViolations } from "./axe";
import type { Locator, Page } from "@playwright/test";
import { fakeRatingFor } from "@askkevin/api/e2e-support";
import { haversineMiles } from "@askkevin/core";
import { SEED, averageOf, gradeOf, priceOf, type SeedRestaurant } from "./seed-data";
import { expect, test } from "./fixtures";

const rows = (page: Page) => page.getByRole("list", { name: "Restaurants" }).getByRole("listitem");
const seed = (name: string): SeedRestaurant => {
  const r = SEED.find((s) => s.name === name);
  if (!r) throw new Error(`no seed row ${name}`);
  return r;
};
const rowFor = (page: Page, name: string): Locator => rows(page).filter({ has: page.getByRole("heading", { name, exact: true }) });
const avgText = (r: SeedRestaurant) => String(Math.round(averageOf(r)! * 10) / 10);
const one = (n: number) => n.toLocaleString("en-US");

/** Height once styles have applied (a dev-mode first paint can precede the stylesheet) and the box is stable. */
async function settledHeight(loc: Locator, atLeast = 120): Promise<number> {
  let h = 0;
  await expect
    .poll(async () => {
      const next = await loc.first().evaluate((el) => el.getBoundingClientRect().height);
      const stable = next === h;
      h = next;
      return stable && next >= atLeast;
    })
    .toBe(true);
  return h;
}

const AREA_OF = (r: SeedRestaurant) => r.area;
async function open(page: Page, name: string): Promise<Locator> {
  await page.goto(`/?areas=${AREA_OF(seed(name))}`);
  const row = rowFor(page, name);
  await expect(row).toBeVisible();
  return row;
}

test.describe("desktop rows", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("a row shows name, cuisine, Google rating with count and link, price and health grade", async ({ page }) => {
    const r = seed("Cumming Square Osteria");
    const g = fakeRatingFor(r.googlePlaceId!);
    const row = await open(page, r.name);
    await expect(row.getByRole("heading", { name: r.name })).toBeVisible();
    await expect(row.getByTestId("cuisine-tag")).toHaveText(["Italian"]);
    await expect(row.getByTestId("rating")).toHaveText(g.rating!.toFixed(1));
    await expect(row.getByTestId("review-count")).toHaveText(`(${one(g.reviewCount!)})`);
    const link = row.getByTestId("google-link");
    await expect(link).toHaveAttribute("href", g.url);
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");
    await expect(link).toContainText("Google");
    await expect(link).toHaveAccessibleName(new RegExp(`^Google listing for ${r.name}`));
    await expect(row.getByTestId("price").locator("[data-filled]")).toHaveText("$".repeat(priceOf(r)!));
    const health = row.getByTestId("health");
    await expect(health).toContainText(`Health grade ${gradeOf(r)}, average ${avgText(r)}`);
    await expect(row.getByTestId("health-number")).toHaveText(avgText(r)); // 92.8: one decimal as given
    await expect(health.locator("svg[data-grade-shape]")).toHaveAttribute("data-grade-shape", "circle");
    await expect(health.locator("svg[data-grade-shape] text")).toHaveText("A");
  });

  test("grade shapes: A circle, B shield, C square", async ({ page }) => {
    for (const [name, shape, letter] of [
      ["Cumming Square Osteria", "circle", "A"],
      ["Lanier Lakeside Grill", "shield", "B"],
      ["Mill Creek Deli", "square", "C"],
    ] as const) {
      expect(gradeOf(seed(name))).toBe(letter);
      const row = await open(page, name);
      await expect(row.getByTestId("health").locator("svg[data-grade-shape]")).toHaveAttribute("data-grade-shape", shape);
      await expect(row.getByTestId("health").locator("svg[data-grade-shape] text")).toHaveText(letter);
    }
  });

  test("a Fail average shows the warning-diamond with the letter and the number", async ({ page }) => {
    const r = seed("Austell Road Tacos");
    expect(gradeOf(r)).toBe("F");
    const row = await open(page, r.name);
    const health = row.getByTestId("health");
    await expect(health.locator("svg[data-grade-shape]")).toHaveAttribute("data-grade-shape", "warning-diamond");
    await expect(health.locator("svg[data-grade-shape] text")).toHaveText("F");
    await expect(row.getByTestId("health-number")).toHaveText("68");
    await expect(health).toContainText("Health grade F, average 68");
  });

  test("no inspection on record: exact text, dashed shape, no number", async ({ page }) => {
    for (const name of ["Windward Pizza Company", "Ball Ground Biscuit Co."]) {
      const row = await open(page, name);
      const health = row.getByTestId("health");
      await expect(health).toHaveText("No inspection on record");
      await expect(health.locator("svg[data-grade-shape]")).toHaveAttribute("data-grade-shape", "dashed-circle");
      await expect(row.getByTestId("health-number")).toHaveCount(0);
      await expect(row).not.toContainText("NaN");
      await expect(health.locator("summary")).toHaveCount(0);
    }
  });

  test("an unmatched place keeps its row: quiet ratings and price states, no Google link", async ({ page }) => {
    const row = await open(page, "Ball Ground Biscuit Co.");
    await expect(row.getByTestId("rating-state")).toHaveText("Ratings unavailable");
    await expect(row.getByTestId("price-state")).toHaveAttribute("data-state", "unavailable");
    await expect(row.getByTestId("price-state")).toHaveText(/^—Price unavailable$/);
    await expect(row.getByTestId("google-link")).toHaveCount(0);
    await expect(row.getByTestId("cuisine-tag")).toHaveCount(0);
    await expect(row.getByRole("heading")).toHaveText("Ball Ground Biscuit Co.");
  });

  test("the disclosure opens by keyboard, explains the number and links to the official record", async ({ page }) => {
    const r = seed("Cumming Square Osteria");
    const row = await open(page, r.name);
    const summary = row.locator("summary");
    await summary.focus();
    await expect(row.getByTestId("health-disclosure")).toBeHidden();
    await page.keyboard.press("Enter");
    const panel = row.getByTestId("health-disclosure");
    await expect(panel).toBeVisible();
    await expect(panel.locator("p")).toHaveText(
      new RegExp(`^Average of ${r.scores.length} inspections in the last 24 months; latest \\d{4}-\\d{2}-\\d{2} score ${r.scores[0]}\\.$`),
    );
    const official = panel.getByRole("link", { name: /^Official record/ });
    await expect(official).toHaveAttribute("href", "https://ga.healthinspections.us/stateofgeorgia/");
    await expect(official).toHaveAttribute("rel", "noopener noreferrer");
    await expect(official).toHaveAttribute("target", "_blank");
    // Not hover-only, and it never covers the stat box text it explains from a clipped position.
    const box = await panel.boundingBox();
    expect(box!.width).toBeGreaterThan(200);
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(summary).toBeFocused();
    // Space opens it too; leaving closes it.
    await page.keyboard.press("Space");
    await expect(panel).toBeVisible();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(panel).toBeHidden();
  });

  test("an outside click closes the disclosure", async ({ page }) => {
    const row = await open(page, "Cumming Square Osteria");
    await row.locator("summary").click();
    const panel = row.getByTestId("health-disclosure");
    await expect(panel).toBeVisible();
    await page.getByRole("heading", { name: "Restaurants", exact: true }).click();
    await expect(panel).toBeHidden();
  });

  test("a stale record (inspection exists, none in the window) says so and still discloses", async ({ page }) => {
    await page.route("**/api/restaurants*", async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      for (const it of body.items) it.health = { average: null, grade: null, count: 0, latestOn: "2022-01-05", latestScore: 88 };
      await route.fulfill({ response: res, json: body });
    });
    const row = await open(page, "Cumming Square Osteria");
    const health = row.getByTestId("health");
    await expect(health).toHaveAttribute("data-state", "stale");
    await expect(health).toContainText("No inspection in the last 24 months");
    await expect(row.getByTestId("health-number")).toHaveCount(0);
    await row.locator("summary").focus();
    await page.keyboard.press("Enter");
    await expect(row.getByTestId("health-disclosure")).toContainText("No inspections in the last 24 months; latest 2022-01-05 score 88.");
  });

  test("tab order inside a row follows the visual order: name, Google, health disclosure, official record, Show on map, Save", async ({ page }) => {
    const row = await open(page, "Cumming Square Osteria");
    await row.getByRole("heading").getByRole("link").focus();
    const here = () => page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? document.activeElement?.tagName);
    await page.keyboard.press("Tab");
    expect(await here()).toBe("google-link");
    await page.keyboard.press("Tab");
    expect(await here()).toBe("SUMMARY");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: /^Official record/ })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(row.getByRole("button", { name: /^Show on map/ })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(row.getByRole("button", { name: /^Save Cumming Square Osteria to shortlist/ })).toBeFocused(); // the row's last control
    await page.keyboard.press("Tab");
    await expect(row.locator("xpath=following-sibling::li[1]").getByRole("heading").getByRole("link")).toBeFocused();
  });

  test("ratings unavailable from the API keeps the row intact", async ({ page }) => {
    await page.route("**/api/restaurants*", async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      for (const it of body.items) {
        if (it.google) it.google = { ...it.google, status: "unavailable", rating: null, reviewCount: null, priceTier: null, cuisines: [] };
      }
      await route.fulfill({ response: res, json: body });
    });
    const r = seed("Cumming Square Osteria");
    const row = await open(page, r.name);
    await expect(row.getByRole("heading", { name: r.name })).toBeVisible();
    await expect(row.getByTestId("rating-state")).toHaveText("Ratings unavailable");
    await expect(row.getByTestId("price-state")).toHaveAttribute("data-state", "unavailable");
    await expect(row.getByTestId("price-state")).toHaveText(/^—Price unavailable$/);
    await expect(row.getByTestId("health")).toContainText(`Health grade A, average ${avgText(r)}`);
    await expect(row.getByTestId("mile-marker")).toHaveText(/Cumming/);
    await expect(row.getByTestId("stat-box")).toBeVisible();
  });

  test("an ok rating with no value says Not rated yet", async ({ page }) => {
    await page.route("**/api/restaurants*", async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      for (const it of body.items) if (it.google) it.google = { ...it.google, rating: null, reviewCount: null };
      await route.fulfill({ response: res, json: body });
    });
    const row = await open(page, "Cumming Square Osteria");
    await expect(row.getByTestId("rating-state")).toHaveText("Not rated yet");
    await expect(row.getByTestId("google-link")).toBeVisible();
  });

  test("the mile marker shows the city without Near me", async ({ page }) => {
    const r = seed("Alpharetta Greens Trattoria");
    const row = await open(page, r.name);
    const marker = row.getByTestId("mile-marker");
    await expect(marker).toHaveAttribute("data-kind", "city");
    await expect(marker).toHaveText(/Alpharetta$/);
  });

  test("the span in view line uses the first and last loaded rows", async ({ page }) => {
    await page.goto("/");
    await expect(rows(page)).toHaveCount(20);
    const names = await rows(page).getByRole("heading").allTextContents();
    const cities = await rows(page).getByTestId("mile-marker").allTextContents();
    const span = page.getByTestId("span-in-view");
    await expect(span).toContainText(`${names[0]!.trim()}, ${cities[0]!.replace(/^City: /, "")} to ${names[19]!.trim()}, ${cities[19]!.replace(/^City: /, "")}`);
    await page.getByRole("button", { name: "Load more" }).click();
    await expect(rows(page).nth(20)).toBeVisible();
    const all = await rows(page).getByRole("heading").allTextContents();
    await expect(span).toContainText(`to ${all[all.length - 1]!.trim()}, `);
  });

  test("skeleton rows are the height of a real row", async ({ page }) => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    await page.route("**/api/restaurants*", async (route) => {
      await gate;
      await route.continue();
    });
    await page.goto("/");
    const sk = page.getByTestId("skeleton-row").first();
    await expect(sk).toBeVisible();
    const skHeight = await settledHeight(sk);
    release();
    await expect(rows(page).first()).toBeVisible();
    const heights = await rows(page).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
    expect(Math.abs(skHeight - Math.min(...heights))).toBeLessThanOrEqual(2);
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(2); // single-line names at this width
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`axe: list with real rows and an open disclosure (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await page.goto("/");
      await expect(rows(page)).toHaveCount(20);
      await rows(page).first().locator("summary").click();
      await expect(rows(page).first().getByTestId("health-disclosure")).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);
    });

    test(`axe: unavailable, unrated, no-inspection and Fail rows (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await page.goto("/?areas=cobb");
      await expect(rowFor(page, "Austell Road Tacos")).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);
      await page.goto("/?areas=cherokee");
      await expect(rowFor(page, "Ball Ground Biscuit Co.")).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);
    });
  }
});

test.describe("near me mile markers", () => {
  test.use({ viewport: { width: 1280, height: 800 }, permissions: ["geolocation"], geolocation: { latitude: 34.07543, longitude: -84.29412 } });

  test("miles from the rounded position, computed in the browser", async ({ page }) => {
    const apiUrls: string[] = [];
    page.on("request", (req) => req.url().includes("/api/") && apiUrls.push(req.url()));
    await page.goto("/");
    await expect(rows(page)).toHaveCount(20);
    await page.getByRole("button", { name: "Near me" }).click();
    await expect(page.getByRole("button", { name: "Near me" })).toHaveAttribute("aria-pressed", "true");
    const r = seed("Alpharetta Greens Trattoria");
    const row = rowFor(page, r.name);
    await expect(row).toBeVisible();
    const marker = row.getByTestId("mile-marker");
    await expect(marker).toHaveAttribute("data-kind", "distance");
    const miles = haversineMiles({ lat: 34.08, lng: -84.29 }, r);
    const expected = miles >= 9.95 ? `${Math.round(miles)} mi` : `${(Math.round(miles * 10) / 10).toFixed(1)} mi`;
    await expect(marker).toHaveText(new RegExp(`${expected.replace(".", "\\.")}$`));
    expect(await marker.textContent()).toMatch(/\d+(\.\d)? mi$/);
    // Every visible marker is a distance now.
    await expect(rows(page).getByTestId("mile-marker").first()).toHaveAttribute("data-kind", "distance");
    // No coordinates anywhere new: only the rounded near param on the existing endpoint.
    expect(apiUrls.every((u) => new URL(u).pathname.startsWith("/api/restaurants") || !/lat|lng/.test(u))).toBe(true);
    // Turning Near me off returns the city.
    await page.getByRole("button", { name: "Near me" }).click();
    await expect(page.getByRole("button", { name: "Near me" })).toHaveAttribute("aria-pressed", "false");
    await expect(rows(page).first().getByTestId("mile-marker")).toHaveAttribute("data-kind", "city");
  });
});

test.describe("phone rows", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the stat box sits below the name with three aligned slots and nothing overflows", async ({ page }) => {
    const row = await open(page, "Cumming Square Osteria");
    const head = (await row.getByRole("heading").boundingBox())!;
    const box = (await row.getByTestId("stat-box").boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(head.y + head.height);
    const slots = await row.getByTestId("stat-box").locator("> div").evaluateAll((els) =>
      els.map((e) => {
        const b = e.getBoundingClientRect();
        return { x: b.x, y: b.y, w: b.width, right: b.right };
      }),
    );
    expect(slots).toHaveLength(3);
    expect(new Set(slots.map((s) => Math.round(s.y))).size).toBe(1);
    expect(slots.every((s) => s.w > 40)).toBe(true);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(over).toBeLessThanOrEqual(0);
    const rowBox = (await row.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(rowBox.x + rowBox.width);
  });

  test("worst-case content (no inspection, unavailable ratings, long name) stays inside the box", async ({ page }) => {
    await page.goto("/?areas=cherokee");
    const row = rowFor(page, "Ball Ground Biscuit Co.");
    await expect(row).toBeVisible();
    const clipped = await row.evaluate((el) => [...el.querySelectorAll<HTMLElement>("dd, dt, h3")].filter((n) => n.scrollWidth > n.clientWidth + 1).length);
    expect(clipped).toBe(0);
    await page.goto("/?areas=north-fulton");
    const long = rowFor(page, "Sandy Springs Mediterranean Grill");
    await expect(long).toBeVisible();
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(over).toBeLessThanOrEqual(0);
  });

  test("the sign-in-free links have a 44px hit area on phone", async ({ page }) => {
    const row = await open(page, "Cumming Square Osteria");
    const g = row.getByTestId("google-link");
    const box = await g.evaluate((el) => el.getBoundingClientRect().height);
    expect(box).toBeGreaterThanOrEqual(44);
    await row.locator("summary").click();
    const rec = (await row.getByRole("link", { name: /^Official record/ }).boundingBox())!;
    expect(rec.height).toBeGreaterThanOrEqual(44);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`axe on the phone list (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await page.goto("/");
      await expect(rows(page)).toHaveCount(20);
      expect(await seriousViolations(page)).toEqual([]);
    });
  }
});

type Item = { establishment: { name: string } };
const WIDTHS = [
  { w: 390, h: 844 },
  { w: 768, h: 1024 },
  { w: 1024, h: 768 },
  { w: 1280, h: 800 },
] as const;

for (const vp of WIDTHS) {
  test.describe(`stable row height at ${vp.w}px`, () => {
    test.use({ viewport: { width: vp.w, height: vp.h } });

    test("every loaded row (and Load more) equals the skeleton row; no blank band under one-line names", async ({ page }) => {
      let first = true;
      await page.route("**/api/restaurants*", async (route) => {
        if (first) {
          first = false;
          await new Promise((r) => setTimeout(r, 1500));
        }
        await route.continue();
      });
      await page.goto("/");
      const sk = page.getByTestId("skeleton-row").first();
      await expect(sk).toBeVisible();
      const skRow = await settledHeight(sk);
      await expect(rows(page)).toHaveCount(20);
      await page.getByRole("button", { name: "Load more" }).click();
      await expect(rows(page).nth(20)).toBeVisible();
      const heights = await rows(page).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
      expect(heights.length).toBeGreaterThan(20);
      for (const h of heights) expect(Math.abs(h - skRow)).toBeLessThanOrEqual(2);

      // No blank band: one-line name to first tag.
      const gaps = await rows(page).evaluateAll((els) =>
        els.flatMap((e) => {
          const a = e.querySelector("h3 a")!;
          const tag = e.querySelector("[data-testid=cuisine-tag]");
          if (!tag || a.getClientRects().length !== 1) return [];
          return [tag.getBoundingClientRect().top - a.getBoundingClientRect().bottom];
        }),
      );
      expect(gaps.length).toBeGreaterThan(5);
      for (const g of gaps) expect(g).toBeLessThanOrEqual(12);
    });

    test("a selected row (Selected badge, Show on map and Save together) keeps the same height and stays on one line", async ({ page }) => {
      await page.goto("/");
      await expect(rows(page)).toHaveCount(20);
      const before = await rows(page).first().evaluate((e) => e.getBoundingClientRect().height);
      await rows(page).first().getByRole("button", { name: /^Show on map/ }).click();
      const list = page.getByRole("group", { name: "View" }).getByRole("button", { name: "List" });
      if (await list.isVisible()) await list.click();
      await expect(rows(page).first().getByTestId("selected-badge")).toBeVisible();
      const row = rows(page).first();
      expect(Math.abs((await row.evaluate((e) => e.getBoundingClientRect().height)) - before)).toBeLessThanOrEqual(2);
      const tops = await row.locator(":scope > div:last-child").locator("button").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2)));
      expect(tops.length).toBe(2); // Show on map and Save share one line
      expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(2);
    });

    test("the list height does not change when the skeleton is replaced, with long, unlisted and unavailable rows", async ({ page }) => {
      await page.route("**/api/restaurants*", async (route) => {
        const res = await route.fetch();
        const body = await res.json();
        const items = (body.items as Item[]).slice();
        const by = (n: string) => items.find((i) => i.establishment.name === n);
        const pick = [
          by("Sandy Springs Mediterranean Grill"),
          by("Chattahoochee River Cafe"), // price not listed
          by("Ball Ground Biscuit Co."), // unmatched: no rating, no price, no inspection
          ...items,
        ].filter((x, i, arr): x is Item => !!x && arr.indexOf(x) === i);
        body.items = pick.slice(0, 6);
        body.nextCursor = null;
        await new Promise((r) => setTimeout(r, 1500));
        await route.fulfill({ response: res, json: body });
      });
      await page.goto("/?areas=north-fulton");
      const sk = page.getByTestId("skeleton-row");
      await expect(sk).toHaveCount(6);
      const skList = await settledHeight(page.locator("ul").filter({ has: sk.first() }), 400);
      const docBefore = await page.evaluate(() => document.documentElement.scrollHeight);
      await expect(rows(page)).toHaveCount(6);
      const realList = (await page.getByRole("list", { name: "Restaurants" }).boundingBox())!.height;
      expect(Math.abs(realList - skList)).toBeLessThanOrEqual(2);
      const docAfter = await page.evaluate(() => document.documentElement.scrollHeight);
      expect(Math.abs(docAfter - docBefore)).toBeLessThanOrEqual(2);
    });

    test("name wrapping is real and clamped, and a three-line name cannot grow the row", async ({ page }) => {
      const LONG = "Sandy Springs Mediterranean Grill and Oyster Bar of North Fulton County";
      await page.route("**/api/restaurants*", async (route) => {
        const res = await route.fetch();
        const body = await res.json();
        const hit = body.items.find((i: Item) => i.establishment.name === "Sandy Springs Mediterranean Grill");
        if (hit) hit.establishment.name = LONG;
        await route.fulfill({ response: res, json: body });
      });
      await page.goto("/?areas=north-fulton");
      const long = rowFor(page, LONG);
      await expect(long).toBeVisible();
      const anchor = long.locator("h3 a");
      await expect(anchor).toHaveAccessibleName(LONG); // full name for assistive tech
      await expect(anchor).toHaveAttribute("title", LONG);
      const h = await rows(page).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
      expect(Math.max(...h) - Math.min(...h)).toBeLessThanOrEqual(2);
      const lines = await long.locator("h3").evaluate((h) => Math.round(h.getBoundingClientRect().height / parseFloat(getComputedStyle(h).lineHeight)));
      expect(lines).toBeLessThanOrEqual(vp.w >= 1024 ? 1 : 2);
    });
  });
}

test.describe("name wrapping at 390px", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test("the long seeded name wraps to two lines and a short one does not", async ({ page }) => {
    await page.goto("/?areas=north-fulton");
    const longA = rowFor(page, "Sandy Springs Mediterranean Grill").locator("h3 a");
    await expect(longA).toBeVisible();
    expect(await longA.evaluate((a) => a.getClientRects().length)).toBeGreaterThan(1);
    await page.goto("/?areas=cobb");
    const shortA = rowFor(page, "Mill Creek Deli").or(rowFor(page, "Cobb Parkway Thai")).locator("h3 a").first();
    await expect(shortA).toBeVisible();
    expect(await shortA.evaluate((a) => a.getClientRects().length)).toBe(1);
  });
});

const FOCUS_VIEWS = [
  { name: "desktop-1280x800", viewport: { width: 1280, height: 800 } },
  { name: "phone-390x844", viewport: { width: 390, height: 844 } },
] as const;
for (const v of FOCUS_VIEWS) {
  for (const scheme of ["light", "dark"] as const) {
    test(`the focus ring on a row name link is not clipped by any ancestor (${v.name} ${scheme})`, async ({ page }) => {
      await page.setViewportSize(v.viewport);
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await page.goto("/");
      await expect(rows(page)).toHaveCount(20);
      // Keyboard-focus the first row's name link (so :focus-visible applies).
      const first = rows(page).first().locator("h3 a");
      for (let i = 0; i < 60 && !(await first.evaluate((a) => a === document.activeElement)); i++) await page.keyboard.press("Tab");
      await expect(first).toBeFocused();
      const res = await first.evaluate((a) => {
        const cs = getComputedStyle(a);
        const grow = parseFloat(cs.outlineWidth) + parseFloat(cs.outlineOffset);
        const r = a.getBoundingClientRect();
        const ring = { l: r.left - grow, t: r.top - grow, r: r.right + grow, b: r.bottom + grow };
        const clipped: string[] = [];
        for (let el = a.parentElement; el; el = el.parentElement) {
          const o = getComputedStyle(el);
          if (o.overflowX === "visible" && o.overflowY === "visible") continue;
          const b = el.getBoundingClientRect();
          // Padding box: inside the borders (and ignoring scrollbars).
          const box = { l: b.left + el.clientLeft, t: b.top + el.clientTop, r: b.left + el.clientLeft + el.clientWidth, b: b.top + el.clientTop + el.clientHeight };
          const tol = 0.5;
          if (ring.l < box.l - tol || ring.t < box.t - tol || ring.r > box.r + tol || ring.b > box.b + tol) {
            clipped.push(`${el.tagName}.${el.className.toString().slice(0, 40)} ring=${JSON.stringify(ring)} box=${JSON.stringify(box)}`);
          }
        }
        return { grow, style: cs.outlineStyle, clipped };
      });
      expect(res.style).toBe("solid");
      expect(res.grow).toBeGreaterThanOrEqual(5);
      expect(res.clipped).toEqual([]);
      const dir = process.env["SHOTS_DIR"];
      if (dir) await rows(page).first().screenshot({ path: `${dir}/${v.name}-${scheme}-name-focus.png` });
    });
  }
}
