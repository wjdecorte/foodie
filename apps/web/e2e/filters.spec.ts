import type { Page } from "@playwright/test";
import { SEED, gradeOf, namesWhere, priceOf } from "./seed-data";
import { installFakeGoogleMaps } from "./fake-google-maps";
import { expect, test } from "./fixtures";

const italian2A = namesWhere((r) => r.cuisine === "italian" && priceOf(r) === 2 && gradeOf(r) === "A");

const rows = (page: Page) => page.getByRole("list", { name: "Restaurants" }).getByRole("listitem");
const rowNames = async (page: Page) => (await rows(page).getByRole("heading").allTextContents()).map((s) => s.trim()).sort();

async function chooseCuisine(page: Page, name: string) {
  await page.getByRole("button", { name: /^Cuisine/ }).click();
  await page.getByRole("checkbox", { name, exact: true }).check();
  await page.keyboard.press("Escape");
}

async function applyItalian2A(page: Page) {
  await chooseCuisine(page, "Italian");
  await page.getByRole("group", { name: "Price range" }).getByRole("button", { name: "$$", exact: true }).click();
  await page.getByLabel("Min. health grade").selectOption({ label: "A (90+)" });
}

test.describe("desktop browse", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("the seed has matches for the headline scenario", () => {
    expect(italian2A.length).toBeGreaterThanOrEqual(3);
    expect(SEED.filter((r) => r.cuisine === "italian").length).toBeGreaterThan(italian2A.length);
  });

  test("Italian + $$ + grade A updates the URL and lists exactly the matching restaurants", async ({ page }) => {
    await page.goto("/");
    await expect(rows(page)).toHaveCount(20);
    await applyItalian2A(page);
    await expect(page).toHaveURL(/\?cuisines=italian&priceMin=2&priceMax=2&minGrade=A$/);
    await expect(rows(page)).toHaveCount(italian2A.length);
    expect(await rowNames(page)).toEqual(italian2A);
    await expect(page.getByTestId("result-count")).toHaveText(new RegExp(`^${italian2A.length} restaurants`));
  });

  test("reload preserves the state", async ({ page }) => {
    await page.goto("/");
    await applyItalian2A(page);
    await expect(rows(page)).toHaveCount(italian2A.length);
    await page.reload();
    await expect(page).toHaveURL(/\?cuisines=italian&priceMin=2&priceMax=2&minGrade=A$/);
    await expect(rows(page)).toHaveCount(italian2A.length);
    expect(await rowNames(page)).toEqual(italian2A);
    await expect(page.getByRole("button", { name: /^Cuisine/ })).toContainText("1");
    await expect(page.getByRole("group", { name: "Price range" }).getByRole("button", { name: "$$", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByLabel("Min. health grade")).toHaveValue("A");
  });

  test("back and forward restore earlier states", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("tab", { name: "Cobb" }).click();
    await expect(page).toHaveURL(/\?areas=cobb$/);
    await expect(page.getByRole("tab", { name: "Cobb" })).toHaveAttribute("aria-selected", "true");
    const cobb = namesWhere((r) => r.area === "cobb");
    await expect.poll(() => rowNames(page)).toEqual(cobb);
    await page.getByRole("tab", { name: "Dunwoody" }).click();
    await expect(page).toHaveURL(/\?areas=dunwoody$/);
    await page.goBack();
    await expect(page).toHaveURL(/\?areas=cobb$/);
    await expect(page.getByRole("tab", { name: "Cobb" })).toHaveAttribute("aria-selected", "true");
    await expect.poll(() => rowNames(page)).toEqual(cobb);
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("tab", { name: "All" })).toHaveAttribute("aria-selected", "true");
    await page.goForward();
    await expect(page.getByRole("tab", { name: "Cobb" })).toHaveAttribute("aria-selected", "true");
  });

  test("header carries the wordmark, the five areas plus All, and the span in view", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Ask Kevin" })).toBeVisible();
    const tabs = page.getByRole("tablist", { name: "Area" }).getByRole("tab");
    await expect(tabs).toHaveText(["All", "Cherokee", "Forsyth", "Cobb", "North Fulton", "Dunwoody"]);
    await expect(page.getByTestId("span-in-view")).toContainText("Span in view");
    await expect(page.getByRole("region", { name: "Map" })).toBeVisible();
  });

  test("keyboard only: every control is reachable in order, operable, and shows a focus ring", async ({ page }) => {
    await page.goto("/");
    await expect(rows(page)).toHaveCount(20);

    const stops: string[] = [];
    const ringOk: boolean[] = [];
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Tab");
      const info = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const cs = getComputedStyle(el);
        const forLabel = el.id ? document.querySelector(`label[for="${el.id}"]`)?.textContent : null;
        const label = el.getAttribute("aria-label") || forLabel || el.textContent || "";
        // Token colour expected for this surface: focusRingOnSign over guide/panel/primary fills,
        // focusRing on page surfaces.
        const resolve = (v: string) => {
          const probe = document.createElement("i");
          probe.style.color = `var(${v})`;
          document.body.appendChild(probe);
          const c = getComputedStyle(probe).color;
          probe.remove();
          return c;
        };
        const onSign = el.classList.contains("f-fill") || el.classList.contains("f-sign") || !!el.closest("header, section[aria-label='Filters']");
        const want = resolve(onSign ? "--ak-color-focus-ring-on-sign" : "--ak-color-focus-ring");
        const ring = cs.outlineStyle === "solid" && parseFloat(cs.outlineWidth) >= 2 && cs.outlineColor === want;
        return { label: label.trim().replace(/\s+/g, " "), ring, tag: el.tagName };
      });
      if (!info) break;
      stops.push(info.label);
      ringOk.push(info.ring);
      if (/^Load more/.test(info.label)) break;
    }
    // Sensible order: skip link, area tabs (one roving stop), cuisine, price (4), selects, near me.
    const idx = (re: RegExp) => stops.findIndex((s) => re.test(s));
    const order = [/^Skip to results/, /^(All|Cherokee)/, /^Cuisine/, /^\$$/, /^\$\$$/, /^\$\$\$$/, /^\$\$\$\$$/, /^Min\. Google rating/, /^Min\. reviews/, /^Min\. health grade/, /^Near me/];
    const at = order.map(idx);
    expect(at.every((n) => n >= 0), `stops: ${JSON.stringify(stops)}`).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(ringOk.every(Boolean), `focus ring missing on: ${stops.filter((_, i) => !ringOk[i]).join(", ")}`).toBe(true);

    // Area tabs: arrows move focus, Enter activates.
    await page.getByRole("tab", { name: "All" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Cherokee" })).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\?areas=forsyth$/);
    await page.keyboard.press("End");
    await expect(page.getByRole("tab", { name: "Dunwoody" })).toBeFocused();
    await page.keyboard.press("Home");
    await page.keyboard.press("Space");
    await expect(page).toHaveURL(/\/$/);

    // Cuisine popover: Enter opens, search, arrows into the list, Space toggles, Escape returns focus.
    const cuisineBtn = page.getByRole("button", { name: /^Cuisine/ });
    await cuisineBtn.focus();
    await page.keyboard.press("Enter");
    const search = page.getByRole("searchbox", { name: "Search cuisines" });
    await expect(search).toBeFocused();
    await page.keyboard.type("ital");
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("checkbox", { name: "Italian", exact: true })).toBeFocused();
    await page.keyboard.press("Space");
    await expect(page.getByRole("checkbox", { name: "Italian", exact: true })).toBeChecked();
    await page.keyboard.press("Escape");
    await expect(cuisineBtn).toBeFocused();
    await expect(page).toHaveURL(/\?cuisines=italian$/);

    // Price: Enter/Space toggle the segmented buttons; extending the range with a second key press.
    const price = page.getByRole("group", { name: "Price range" });
    await price.getByRole("button", { name: "$$", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/priceMin=2&priceMax=2/);
    await price.getByRole("button", { name: "$$$", exact: true }).focus();
    await page.keyboard.press("Space");
    await expect(page).toHaveURL(/priceMin=2&priceMax=3/);

    // Selects are native: keyboard operation is the platform's. On macOS ArrowDown opens the list
    // instead of changing the value, so the value is set with type-ahead, which works everywhere.
    await page.getByLabel("Min. Google rating").focus();
    await page.keyboard.type("3");
    await expect(page).toHaveURL(/minGoogle=3\.5/);
    await page.getByLabel("Min. reviews").focus();
    await page.keyboard.type("2");
    await expect(page).toHaveURL(/minReviews=25/);
    await page.getByLabel("Min. health grade").focus();
    await page.keyboard.type("A (");
    await expect(page).toHaveURL(/minGrade=A/);

    // Checkboxes become operable once their filter is set.
    const noInsp = page.getByRole("checkbox", { name: "Include restaurants with no inspection on record" });
    await noInsp.focus();
    await page.keyboard.press("Space");
    await expect(page).toHaveURL(/includeNoInspection=true/);
    const unknownPrice = page.getByRole("checkbox", { name: "Include unknown price" });
    await unknownPrice.focus();
    await page.keyboard.press("Space");
    await expect(page).toHaveURL(/includeUnknownPrice=true/);

    // Clear all by keyboard.
    await page.getByRole("button", { name: "Clear all" }).focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/$/);
  });

  test("the cuisine popover is not clipped and sits above the page", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /^Cuisine/ }).click();
    const pop = page.getByRole("dialog", { name: "Cuisine" }).or(page.locator("[popover]:popover-open"));
    await expect(pop.first()).toBeVisible();
    const res = await page.evaluate(() => {
      const el = document.querySelector("[popover]:popover-open") as HTMLElement;
      const r = el.getBoundingClientRect();
      const pts: [number, number][] = [
        [r.left + 4, r.top + 4],
        [r.right - 4, r.top + 4],
        [r.left + 4, r.bottom - 4],
        [r.right - 4, r.bottom - 4],
        [(r.left + r.right) / 2, r.bottom - 4],
      ];
      return {
        inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
        top: pts.every(([x, y]) => el.contains(document.elementFromPoint(x, y))),
        height: r.height,
      };
    });
    expect(res.inside).toBe(true);
    expect(res.top).toBe(true);
    expect(res.height).toBeGreaterThan(150);
  });

  test("a deep link issues exactly one API request, carrying the deep-link query", async ({ page }) => {
    const urls: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/restaurants")) urls.push(r.url());
    });
    await page.goto("/?cuisines=italian&priceMin=2&priceMax=2");
    await expect(rows(page).first()).toBeVisible();
    await expect(page.getByRole("group", { name: "Price range" }).getByRole("button", { name: "$$", exact: true })).toHaveAttribute("aria-pressed", "true");
    expect(urls).toHaveLength(1);
    expect(new URL(urls[0]!).search).toBe("?cuisines=italian&priceMin=2&priceMax=2");
  });

  test("cuisines from the URL that are not in the list can be removed one by one", async ({ page }) => {
    await page.goto("/?cuisines=ethiopian,italian");
    const trigger = page.getByRole("button", { name: /^Cuisine/ });
    await expect(trigger).toHaveAccessibleName("Cuisine, 2 selected");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await trigger.click();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await page.getByRole("button", { name: "Remove Ethiopian" }).click();
    await expect(page).toHaveURL(/\?cuisines=italian$/);
    await expect(page.getByRole("button", { name: "Remove Ethiopian" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  test("Load more appends the next page without duplicates", async ({ page }) => {
    await page.goto("/");
    await expect(rows(page)).toHaveCount(20);
    await page.getByRole("button", { name: "Load more" }).click();
    await expect(rows(page)).toHaveCount(SEED.length);
    const names = await rowNames(page);
    expect(new Set(names).size).toBe(SEED.length);
    await expect(page.getByRole("button", { name: "Load more" })).toHaveCount(0);
  });

  test("an empty result names the filter to relax and offers to clear it", async ({ page }) => {
    await page.goto("/?cuisines=vietnamese&minGrade=A");
    const empty = page.getByTestId("empty-state");
    await expect(empty).toBeVisible();
    await expect(empty).toContainText("Cuisine");
    await expect(empty).toContainText("Health grade");
    await empty.getByRole("button", { name: "Clear Cuisine" }).click();
    await expect(page).toHaveURL(/\?minGrade=A$/);
    await expect(rows(page).first()).toBeVisible();
  });

  test("an API failure shows an error with Retry, and Retry recovers", async ({ page }) => {
    await page.route("**/api/restaurants*", (route) => route.fulfill({ status: 500, json: { error: "internal" } }));
    await page.goto("/");
    const alert = page.getByTestId("error-state");
    await expect(alert).toContainText("load restaurants");
    await page.unroute("**/api/restaurants*");
    await alert.getByRole("button", { name: "Retry" }).click();
    await expect(rows(page)).toHaveCount(20);
    await expect(page.getByTestId("error-state")).toHaveCount(0);
  });

  test("shows skeleton rows while loading", async ({ page }) => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await page.route("**/api/restaurants*", async (route) => {
      await gate;
      await route.continue();
    });
    await page.goto("/");
    await expect(page.getByTestId("skeleton-row").first()).toBeVisible();
    release();
    await expect(rows(page)).toHaveCount(20);
    await expect(page.getByTestId("skeleton-row")).toHaveCount(0);
  });

  test("the ratings-unavailable notice appears only when the API reports it", async ({ page }) => {
    await page.goto("/");
    await expect(rows(page)).toHaveCount(20);
    await expect(page.getByText("Google ratings unavailable for some results")).toHaveCount(0);

    await page.route("**/api/restaurants*", async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      await route.fulfill({ response: res, json: { ...body, ratingFilterSkipped: ["google"] } });
    });
    await page.goto("/?minGoogle=4");
    await expect(page.getByText("Google ratings unavailable for some results")).toBeVisible();
  });

  test("an empty page with mayHaveMore keeps searching, then offers Keep searching", async ({ page }) => {
    const calls: string[] = [];
    await page.route("**/api/restaurants*", async (route) => {
      calls.push(route.request().url());
      await route.fulfill({ json: { items: [], nextCursor: "c" + calls.length, ratingFilterSkipped: [], mayHaveMore: true } });
    });
    await page.goto("/?minGoogle=4.5");
    const more = page.getByRole("button", { name: "Keep searching" });
    await expect(more).toBeVisible();
    // Distinct requests: the first page plus at most three automatic continuations.
    const distinct = new Set(calls).size;
    expect(distinct).toBeGreaterThan(1);
    expect(distinct).toBeLessThanOrEqual(5);
    await expect(page.getByTestId("empty-state")).toHaveCount(0);

    // The mocked cursors are not real: send the continuation to the real API without one.
    await page.unroute("**/api/restaurants*");
    await page.route("**/api/restaurants*", (route) => {
      const u = new URL(route.request().url());
      u.searchParams.delete("cursor");
      u.searchParams.delete("minGoogle");
      return route.continue({ url: u.toString() });
    });
    await more.click();
    await expect(rows(page).first()).toBeVisible();
  });

  test("an auto-continued search finds results without user action", async ({ page }) => {
    let n = 0;
    await page.route("**/api/restaurants*", async (route) => {
      n++;
      if (n === 1) {
        await route.fulfill({ json: { items: [], nextCursor: "next", ratingFilterSkipped: [], mayHaveMore: true } });
      } else {
        // the mocked cursor is not real: continue to the real API without it
        const u = new URL(route.request().url());
        u.searchParams.delete("cursor");
        await route.continue({ url: u.toString() });
      }
    });
    await page.goto("/");
    await expect(rows(page).first()).toBeVisible();
    expect(n).toBe(2);
  });
});

test.describe("near me", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("keeps coordinates out of the URL and sends rounded coordinates to the API", async ({ browser }) => {
    const context = await browser.newContext({
      permissions: ["geolocation"],
      geolocation: { latitude: 34.07543, longitude: -84.29412 },
      baseURL: process.env["E2E_BASE_URL"],
    });
    await installFakeGoogleMaps(context); // the map pane would otherwise try the real Google network
    const page = await context.newPage();
    const apiUrls: string[] = [];
    page.on("request", (req) => {
      if (req.url().includes("/api/restaurants")) apiUrls.push(req.url());
    });
    await page.goto("/");
    await expect(rows(page)).toHaveCount(20);
    expect(apiUrls.every((u) => !u.includes("near="))).toBe(true);

    await page.getByRole("button", { name: "Near me" }).click();
    await expect(page.getByRole("button", { name: "Near me" })).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(/[?&]nearme=5(&|$)/);
    // Not a single coordinate digit in the URL.
    expect(new URL(page.url()).search).toBe("?nearme=5");
    expect(new URL(page.url()).search + new URL(page.url()).hash).not.toMatch(/\d+\.\d+/);

    await expect.poll(() => apiUrls.some((u) => new URL(u).searchParams.has("near"))).toBe(true);
    const nearUrl = apiUrls.find((u) => new URL(u).searchParams.has("near"))!;
    expect(new URL(nearUrl).searchParams.get("near")).toBe("34.08,-84.29,5");

    // Nearby results only; Alpharetta is the seed's centre, Cherokee County is far away.
    await expect.poll(async () => (await rowNames(page)).includes("Alpharetta Greens Trattoria")).toBe(true);
    expect(await rowNames(page)).not.toContain("Canton Hearth Trattoria");

    await page.getByLabel("Radius").selectOption({ label: "10 mi" });
    await expect(page).toHaveURL(/nearme=10/);
    await expect.poll(() => apiUrls.some((u) => new URL(u).searchParams.get("near") === "34.08,-84.29,10")).toBe(true);

    // The coordinates survive a reload in the same tab (session storage) but are not in the URL.
    await page.reload();
    await expect(page.getByRole("button", { name: "Near me" })).toHaveAttribute("aria-pressed", "true");

    // Clearing switches it off.
    await page.getByRole("button", { name: "Near me" }).click();
    await expect(page).toHaveURL(/^[^?]*$/);
    await expect(page.getByRole("button", { name: "Near me" })).toHaveAttribute("aria-pressed", "false");
    await context.close();
  });

  test("the stored position is rounded, never logged, and forgotten when Near me goes off", async ({ browser }) => {
    const context = await browser.newContext({
      permissions: ["geolocation"],
      geolocation: { latitude: 34.07543, longitude: -84.29412 },
      baseURL: process.env["E2E_BASE_URL"],
    });
    await installFakeGoogleMaps(context); // the map pane would otherwise try the real Google network
    const page = await context.newPage();
    const logs: string[] = [];
    page.on("console", (m) => logs.push(m.text()));
    const stored = () => page.evaluate(() => window.sessionStorage.getItem("ask-kevin:nearme"));
    const turnOn = async () => {
      await page.getByRole("button", { name: "Near me" }).click();
      await expect(page).toHaveURL(/nearme=5/);
      const raw = await stored();
      expect(raw).not.toBeNull();
      expect(raw).not.toMatch(/\d+\.\d{3,}/); // at most 2 decimals
      const hs = await page.evaluate(() => JSON.stringify(window.history.state));
      expect(hs).not.toMatch(/\d+\.\d{3,}/);
    };
    await page.goto("/");
    await expect(rows(page)).toHaveCount(20);

    await turnOn();
    await page.getByRole("button", { name: "Near me" }).click(); // off by button
    await expect(page).toHaveURL(/^[^?]*$/);
    expect(await stored()).toBeNull();

    await turnOn();
    await page.getByRole("button", { name: "Clear all" }).click();
    await expect(page).toHaveURL(/^[^?]*$/);
    expect(await stored()).toBeNull();

    await turnOn();
    await page.goBack(); // off by browser Back
    await expect(page).toHaveURL(/^[^?]*$/);
    await expect.poll(stored).toBeNull();

    expect(logs.join("\n")).not.toMatch(/34\.0754|84\.2941/);
    await context.close();
  });

  test("a denied or unavailable location shows a message and leaves the filter off", async ({ browser }) => {
    const context = await browser.newContext({ baseURL: process.env["E2E_BASE_URL"] }); // no geolocation permission
    await installFakeGoogleMaps(context); // the map pane would otherwise try the real Google network
    const page = await context.newPage();
    await page.goto("/");
    await expect(rows(page)).toHaveCount(20);
    await page.getByRole("button", { name: "Near me" }).click();
    await expect(page.getByTestId("nearme-message")).toContainText(/location/i);
    await expect(page.getByRole("button", { name: "Near me" })).toHaveAttribute("aria-pressed", "false");
    await expect(page).toHaveURL(/^[^?]*$/);
    await context.close();
  });

  test("a shared link with nearme=5 asks for permission again", async ({ browser }) => {
    const context = await browser.newContext({ baseURL: process.env["E2E_BASE_URL"] });
    await installFakeGoogleMaps(context); // the map pane would otherwise try the real Google network
    const page = await context.newPage();
    await page.goto("/?nearme=5");
    await expect(page.getByRole("button", { name: "Near me" })).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("nearme-message")).toContainText("Share your location");
    await expect(page.getByTestId("result-count")).toContainText("Showing all results; share your location to filter by distance");
    await expect(page.getByLabel("Radius")).toHaveValue("5");
    await context.close();
  });
});

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("collapses the header, filters through one Filters sheet with an active count", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Ask Kevin" })).toBeVisible();
    await expect(page.getByRole("tablist", { name: "Area" })).toBeHidden();
    await expect(page.getByRole("group", { name: "Price range" })).toBeHidden();
    await expect(page.getByRole("region", { name: "Map" })).toBeHidden();
    await expect(rows(page).first()).toBeVisible();

    const open = page.getByRole("button", { name: /^Filters/ });
    await expect(open).toBeVisible();
    await expect(open).toHaveAccessibleName("Filters");
    const box = await open.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);

    await open.click();
    const sheet = page.getByRole("dialog", { name: "Filters" });
    await expect(sheet).toBeVisible();
    await sheet.getByRole("tab", { name: "Cobb" }).click();
    await sheet.getByRole("group", { name: "Price range" }).getByRole("button", { name: "$$", exact: true }).click();
    await sheet.getByRole("button", { name: /^Cuisine/ }).click();
    await page.getByRole("checkbox", { name: "Italian", exact: true }).check();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeVisible(); // Escape closed only the popover
    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(sheet).toBeHidden();

    await expect(page).toHaveURL(/\?areas=cobb&cuisines=italian&priceMin=2&priceMax=2$/);
    await expect(open).toHaveAccessibleName("Filters, 3 active");
    const want = namesWhere((r) => r.area === "cobb" && r.cuisine === "italian" && priceOf(r) === 2);
    await expect.poll(() => rowNames(page)).toEqual(want);
  });

  test("focus returns to the Filters button after Done, the close button and Escape", async ({ page }) => {
    await page.goto("/");
    const open = page.getByRole("button", { name: /^Filters/ });
    const sheet = page.getByRole("dialog", { name: "Filters" });
    for (const how of ["done", "x", "escape"] as const) {
      await open.click();
      await expect(sheet).toBeVisible();
      if (how === "done") await sheet.getByRole("button", { name: "Done" }).click();
      else if (how === "x") await sheet.getByRole("button", { name: "Close filters" }).click();
      else await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();
      await expect(open).toBeFocused();
    }
  });

  test("the cuisine popover inside the sheet is not clipped", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /^Filters/ }).click();
    const sheet = page.getByRole("dialog", { name: "Filters" });
    await sheet.getByRole("button", { name: /^Cuisine/ }).click();
    const res = await page.evaluate(() => {
      const el = document.querySelector("[popover]:popover-open") as HTMLElement;
      const r = el.getBoundingClientRect();
      return {
        inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
        top: el.contains(document.elementFromPoint((r.left + r.right) / 2, r.bottom - 4)),
      };
    });
    expect(res).toEqual({ inside: true, top: true });
  });

  test("filter controls keep 44px touch targets", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /^Filters/ }).click();
    const sheet = page.getByRole("dialog", { name: "Filters" });
    const small = await sheet.evaluate((root) => {
      const bad: string[] = [];
      for (const el of root.querySelectorAll<HTMLElement>("button, select, input[type=search], [role=tab], label:has(input[type=checkbox])")) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.height < 43.5 || r.width < 43.5) bad.push(`${el.tagName} ${el.textContent?.trim().slice(0, 20)} ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
      return bad;
    });
    expect(small).toEqual([]);
  });
});
