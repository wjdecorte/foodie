import AxeBuilder from "@axe-core/playwright";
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
    await expect(row.getByText("Price not listed")).toBeVisible();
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

  test("tab order inside a row follows the visual order: name, Google, health disclosure, official record", async ({ page }) => {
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
    await expect(row.getByText("Price not listed")).toBeVisible();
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
    const skHeight = (await sk.boundingBox())!.height;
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
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
    });

    test(`axe: unavailable, unrated, no-inspection and Fail rows (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await page.goto("/?areas=cobb");
      await expect(rowFor(page, "Austell Road Tacos")).toBeVisible();
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
      await page.goto("/?areas=cherokee");
      await expect(rowFor(page, "Ball Ground Biscuit Co.")).toBeVisible();
      const r2 = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      expect(r2.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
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

  test("row height does not depend on name wrapping: every real row equals the skeleton, and the list does not shift", async ({ page }) => {
    // Six rows, longest names first, so wrapped names are certainly present.
    await page.route("**/api/restaurants*", async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      body.items = [...body.items].sort((x: { establishment: { name: string } }, y: { establishment: { name: string } }) => y.establishment.name.length - x.establishment.name.length).slice(0, 6);
      body.nextCursor = null;
      await new Promise((r) => setTimeout(r, 600));
      await route.fulfill({ response: res, json: body });
    });
    await page.goto("/?areas=north-fulton");
    const list = page.locator("ul").filter({ has: page.getByTestId("skeleton-row") });
    const sk = page.getByTestId("skeleton-row");
    await expect(sk.first()).toBeVisible();
    await expect(sk).toHaveCount(6);
    const skRow = (await sk.first().boundingBox())!.height;
    const skList = (await list.boundingBox())!.height;
    await expect(rows(page)).toHaveCount(6);
    const heights = await rows(page).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
    for (const h of heights) expect(Math.abs(h - skRow)).toBeLessThanOrEqual(2);
    const wrapped = await rows(page).getByRole("heading").evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 40).length);
    expect(wrapped, "at least one seeded name wraps at 390px").toBeGreaterThan(0);
    const realList = (await page.getByRole("list", { name: "Restaurants" }).boundingBox())!.height;
    expect(Math.abs(realList - skList)).toBeLessThanOrEqual(2);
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
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
    });
  }
});
