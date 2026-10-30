import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { KEY, blockStorage, idOf, makeLocalStorageUnwritable, presetShortlist } from "./shortlist-helpers";

const rows = (page: Page) => page.getByRole("list", { name: "Restaurants" }).getByRole("listitem");
const saved = (page: Page) => page.getByRole("list", { name: "Saved restaurants" }).getByRole("listitem");
const rowFor = (page: Page, name: string): Locator => rows(page).filter({ has: page.getByRole("heading", { name, exact: true }) });
const saveIn = (row: Locator, name: string) => row.getByRole("button", { name: new RegExp(`^(Save ${name} to shortlist|Saved ${name}, remove from shortlist)$`) });
const headerLink = (page: Page) => page.getByTestId("shortlist-link");
const stored = (page: Page) => page.evaluate((k) => JSON.parse(window.localStorage.getItem(k) ?? "[]") as string[], KEY);
const names = (page: Page) => saved(page).getByRole("heading").allTextContents();

const A = "Cumming Square Osteria";
const B = "Sawnee Taco Bar";
const C = "Forsyth Curry Garden";

test.describe("save and unsave", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("a row toggles Save / Saved with a pressed state, a check marker, a live announcement and a live header count", async ({ page, request }) => {
    const id = await idOf(request, A);
    await page.goto("/?areas=forsyth");
    const row = rowFor(page, A);
    const btn = saveIn(row, A);
    await expect(btn).toHaveText("Save");
    await expect(btn).toHaveText("Save");
    await expect(btn).toHaveAccessibleName(`Save ${A} to shortlist`);
    await expect(headerLink(page)).toHaveText("Shortlist (0)");

    await btn.click();
    await expect(btn).toHaveText("Saved");
    await expect(btn).toHaveText("Saved");
    await expect(btn).toHaveAccessibleName(`Saved ${A}, remove from shortlist`);
    await expect(btn.locator("svg")).toHaveCount(1); // the check marker: a shape cue, not colour alone
    await expect(row.getByRole("status").filter({ hasText: "Saved" })).toHaveText(`Saved ${A}. Shortlist has 1.`);
    await expect(headerLink(page)).toHaveText("Shortlist (1)");
    await expect(headerLink(page)).toHaveAccessibleName("Shortlist, 1 saved");
    expect(await stored(page)).toEqual([id]);

    await btn.click();
    await expect(btn).toHaveText("Save");
    await expect(row.getByRole("status").filter({ hasText: "Removed" })).toHaveText(`Removed ${A}. Shortlist has 0.`);
    await expect(headerLink(page)).toHaveText("Shortlist (0)");
  });

  test("Saved looks different from Save: keylined yellow fill plus a different marker, not colour alone", async ({ page }) => {
    await page.goto("/?areas=forsyth");
    const btn = saveIn(rowFor(page, A), A);
    const read = () =>
      btn.evaluate((el) => {
        const cs = getComputedStyle(el);
        return { border: parseFloat(cs.borderTopWidth), bg: cs.backgroundColor, color: cs.color, path: el.querySelector("svg path")!.getAttribute("d") };
      });
    const before = await read();
    await btn.click();
    await page.mouse.move(0, 0);
    await expect.poll(async () => (await read()).bg).not.toBe(before.bg); // past the colour transition
    const after = await read();
    expect(after.bg).not.toBe(before.bg);
    expect(after.color).not.toBe(before.color);
    expect(after.border).toBeGreaterThanOrEqual(2); // the keyline
    expect(after.path).not.toBe(before.path); // bookmark -> check marker
    await expect(btn.locator("svg")).toHaveCount(1);
  });

  test("Label in Name: the computed accessible name starts with the visible text, in both states, on rows, the Pick panel and the detail page", async ({ page, request }) => {
    const startsWithVisible = async (controls: Locator) => {
      const n = await controls.count();
      expect(n).toBeGreaterThan(0);
      for (let i = 0; i < n; i++) {
        const c = controls.nth(i);
        const visible = ((await c.textContent()) ?? "").trim();
        await expect(c).toHaveAccessibleName(new RegExp(`^${visible}\\b`)); // Playwright's computed accessible name
      }
    };
    await page.goto("/?areas=forsyth");
    const rowsSave = page.getByRole("list", { name: "Restaurants" }).getByTestId("save-button");
    await expect(rowsSave.first()).toBeVisible();
    expect(await rowsSave.count()).toBeGreaterThan(3);
    await startsWithVisible(rowsSave);
    for (let i = 0; i < 3; i++) await rowsSave.nth(i).click();
    await expect(rowsSave.filter({ hasText: "Saved" })).toHaveCount(3);
    await startsWithVisible(rowsSave);
    expect(await rowsSave.evaluateAll((els) => els.some((e) => e.hasAttribute("aria-pressed")))).toBe(false);

    await page.getByRole("button", { name: "Pick one for me" }).click();
    const pickSave = page.getByTestId("pick-panel").getByTestId("save-button");
    await expect(pickSave).toBeVisible();
    await startsWithVisible(pickSave);
    await pickSave.click();
    await expect(pickSave).toHaveText(/Saved|Save/);
    await startsWithVisible(pickSave);

    const id = await idOf(request, C);
    await page.goto(`/restaurants/${id}`);
    const detailSave = page.locator('[data-slot="save"]').getByTestId("save-button");
    await expect(detailSave).toBeVisible();
    await startsWithVisible(detailSave);
    await detailSave.click(); // the other state (C may or may not already be among the saved rows)
    await expect.poll(async () => (await detailSave.getAttribute("data-saved")) !== null).toBe(true);
    await startsWithVisible(detailSave);
    await detailSave.click();
    await startsWithVisible(detailSave);
  });

  test("persists across a reload and shows on the detail page; unsaving there updates the list", async ({ page, request }) => {
    const id = await idOf(request, A);
    await page.goto("/?areas=forsyth");
    await saveIn(rowFor(page, A), A).click();
    await page.reload();
    await expect(saveIn(rowFor(page, A), A)).toHaveText("Saved");
    await expect(headerLink(page)).toHaveText("Shortlist (1)");

    await page.goto(`/restaurants/${id}`);
    const detailBtn = page.locator('[data-slot="save"]').getByRole("button", { name: `Saved ${A}, remove from shortlist` });
    await expect(detailBtn).toHaveText("Saved");
    await expect(headerLink(page)).toHaveText("Shortlist (1)");
    await detailBtn.click();
    await expect(page.locator('[data-slot="save"]').getByRole("button", { name: `Save ${A} to shortlist` })).toHaveText("Save");
    await expect(headerLink(page)).toHaveText("Shortlist (0)");
    expect(await stored(page)).toEqual([]);

    await page.goto("/?areas=forsyth");
    await expect(saveIn(rowFor(page, A), A)).toHaveText("Save");
  });

  test("saving from the detail page shows as saved in the browse list", async ({ page, request }) => {
    const id = await idOf(request, B);
    await page.goto(`/restaurants/${id}`);
    await page.locator('[data-slot="save"]').getByRole("button", { name: `Save ${B} to shortlist` }).click();
    await page.goto("/?areas=forsyth");
    await expect(saveIn(rowFor(page, B), B)).toHaveText("Saved");
  });

  test("a second tab follows the first through the storage event, in both directions", async ({ page, context }) => {
    await page.goto("/?areas=forsyth");
    const other = await context.newPage();
    await other.goto("/?areas=forsyth");
    await expect(rowFor(other, A)).toBeVisible();
    await saveIn(rowFor(page, A), A).click();
    await expect(headerLink(other)).toHaveText("Shortlist (1)");
    await expect(saveIn(rowFor(other, A), A)).toHaveText("Saved");
    await saveIn(rowFor(other, B), B).click();
    await expect(headerLink(page)).toHaveText("Shortlist (2)");
    await expect(saveIn(rowFor(page, B), B)).toHaveText("Saved");
    await saveIn(rowFor(other, A), A).click();
    await expect(saveIn(rowFor(page, A), A)).toHaveText("Save");
    await expect(headerLink(page)).toHaveText("Shortlist (1)");
  });

  test("with localStorage blocked the list falls back to sessionStorage and survives a full navigation", async ({ page, request }) => {
    const id = await idOf(request, A);
    await blockStorage(page, "localStorage");
    await page.goto("/?areas=forsyth");
    await saveIn(rowFor(page, A), A).click();
    await expect(headerLink(page)).toHaveText("Shortlist (1)");
    await expect(page.getByTestId("storage-notice")).toHaveText(/Saving is limited to this tab/);
    await headerLink(page).click();
    await expect(page).toHaveURL(/\/shortlist$/);
    await expect.poll(() => names(page)).toEqual([A]);
    expect(await page.evaluate((k) => JSON.parse(window.sessionStorage.getItem(k)!), KEY)).toEqual([id]);
    await expect(headerLink(page)).toHaveText("Shortlist (1)");
  });

  test("with localStorage readable but unwritable the saves land in sessionStorage and survive a full navigation", async ({ page, request }) => {
    await makeLocalStorageUnwritable(page);
    await page.goto("/?areas=forsyth");
    await saveIn(rowFor(page, A), A).click();
    await saveIn(rowFor(page, B), B).click();
    await expect(page.getByTestId("storage-notice")).toHaveText(/Saving is limited to this tab/);
    await headerLink(page).click();
    await expect(page).toHaveURL(/\/shortlist$/);
    await expect.poll(() => names(page)).toEqual([A, B]);
    await expect(headerLink(page)).toHaveText("Shortlist (2)");
    expect(await page.evaluate((k) => JSON.parse(window.sessionStorage.getItem(k)!), KEY)).toEqual([await idOf(request, A), await idOf(request, B)]);
  });

  test.describe("localStorage holds a stale list and every write throws", () => {
    test.use({ viewport: { width: 1280, height: 800 } });
    const setup = async (page: Page, request: Parameters<typeof idOf>[0]) => {
      const ids = [await idOf(request, A), await idOf(request, B), await idOf(request, C)];
      await presetShortlist(page, ids); // written to localStorage BEFORE the write hook is installed
      await makeLocalStorageUnwritable(page);
      await page.goto("/shortlist");
      await expect.poll(() => names(page)).toEqual([A, B, C]);
    };

    test("a removal survives a full navigation", async ({ page, request }) => {
      await setup(page, request);
      await page.getByRole("button", { name: `Remove ${A} from shortlist` }).click();
      await expect.poll(() => names(page)).toEqual([B, C]);
      await page.goto("/shortlist");
      await expect.poll(() => names(page)).toEqual([B, C]);
      await expect(headerLink(page)).toHaveText("Shortlist (2)");
    });

    test("Clear shortlist survives a full navigation", async ({ page, request }) => {
      await setup(page, request);
      await page.getByRole("button", { name: "Clear shortlist" }).click();
      await page.getByRole("button", { name: "Yes, clear shortlist" }).click();
      await expect(page.getByTestId("shortlist-empty")).toBeVisible();
      await page.goto("/shortlist");
      await expect(page.getByTestId("shortlist-empty")).toBeVisible();
      await expect(headerLink(page)).toHaveText("Shortlist (0)");
    });

    test("a reorder survives a full navigation", async ({ page, request }) => {
      await setup(page, request);
      await page.getByRole("button", { name: `Move down: ${A}` }).click();
      await expect.poll(() => names(page)).toEqual([B, A, C]);
      await page.goto("/shortlist");
      await expect.poll(() => names(page)).toEqual([B, A, C]);
    });
  });

  test("with both storages blocked it keeps the list in memory and says the limit is this page", async ({ page }) => {
    await blockStorage(page);
    await page.goto("/?areas=forsyth");
    await expect(rowFor(page, A)).toBeVisible();
    await expect(page.getByTestId("storage-notice")).toHaveCount(0);
    await saveIn(rowFor(page, A), A).click();
    await expect(saveIn(rowFor(page, A), A)).toHaveText("Saved");
    await expect(headerLink(page)).toHaveText("Shortlist (1)");
    await expect(page.getByTestId("storage-notice")).toHaveText(/Saving is limited to this page/);
    await saveIn(rowFor(page, B), B).click();
    await expect(headerLink(page)).toHaveText("Shortlist (2)");
    await expect(page.getByTestId("storage-notice")).toHaveCount(1);
    await page.getByTestId("storage-notice").getByRole("button", { name: "Got it" }).click();
    await expect(page.getByTestId("storage-notice")).toHaveCount(0);
    await saveIn(rowFor(page, C), C).click();
    await expect(headerLink(page)).toHaveText("Shortlist (3)");
    await expect(page.getByTestId("storage-notice")).toHaveCount(0); // once
  });

  test("a full shortlist says so instead of failing silently", async ({ page }) => {
    const ids = Array.from({ length: 200 }, (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`);
    await presetShortlist(page, ids);
    await page.goto("/?areas=forsyth");
    await expect(headerLink(page)).toHaveText("Shortlist (200)");
    const btn = saveIn(rowFor(page, A), A);
    await btn.click();
    await expect(btn).toHaveText("Save");
    await expect(rowFor(page, A).getByTestId("save-full")).toHaveText("Shortlist is full (200)");
    await expect(rowFor(page, A).getByRole("status").filter({ hasText: "full" })).toHaveText("Shortlist is full (200)");
    await expect(headerLink(page)).toHaveText("Shortlist (200)");
  });

  test("junk in storage is ignored, not fatal", async ({ page }) => {
    await page.addInitScript((k) => window.localStorage.setItem(k, "{{not json"), KEY);
    await page.goto("/?areas=forsyth");
    await expect(headerLink(page)).toHaveText("Shortlist (0)");
    await saveIn(rowFor(page, A), A).click();
    await expect(headerLink(page)).toHaveText("Shortlist (1)");
  });
});

test.describe("shortlist page", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("lists the saved restaurants in saved order, fetched through by-ids", async ({ page, request }) => {
    const ids = [await idOf(request, B), await idOf(request, A), await idOf(request, C)];
    await presetShortlist(page, ids);
    const byIds: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/restaurants/by-ids")) byIds.push(new URL(r.url()).searchParams.get("ids")!);
    });
    await page.goto("/shortlist");
    await expect(page).toHaveTitle("Shortlist – Ask Kevin");
    await expect(page.getByRole("heading", { level: 1, name: "Shortlist" })).toBeVisible();
    await expect.poll(() => names(page)).toEqual([B, A, C]);
    expect(byIds).toEqual([ids.join(",")]);
    await expect(page.getByTestId("shortlist-count")).toHaveText("3 saved restaurants");
    await expect(headerLink(page)).toHaveAttribute("aria-current", "page");
    await expect(headerLink(page)).toHaveText("Shortlist (3)");
    // the same row component: rating, price and health are there
    await expect(saved(page).first().getByTestId("stat-box")).toBeVisible();
    await expect(page.locator('[data-slot="share-sync"]')).toBeEmpty();
  });

  test("Move up / Move down reorder, persist, announce the position and disable at the ends", async ({ page, request }) => {
    await presetShortlist(page, [await idOf(request, A), await idOf(request, B), await idOf(request, C)]);
    await page.goto("/shortlist");
    await expect.poll(() => names(page)).toEqual([A, B, C]);
    const up = (n: string) => page.getByRole("button", { name: `Move up: ${n}` });
    const down = (n: string) => page.getByRole("button", { name: `Move down: ${n}` });
    await expect(up(A)).toBeDisabled();
    await expect(down(C)).toBeDisabled();
    await expect(up(B)).toBeEnabled();

    await down(A).click();
    await expect.poll(() => names(page)).toEqual([B, A, C]);
    await expect(page.getByTestId("shortlist-status")).toHaveText(`Moved ${A} down. Now 2 of 3.`);
    await expect(down(A)).toBeFocused(); // focus stays with the control you used

    await down(A).click();
    await expect.poll(() => names(page)).toEqual([B, C, A]);
    await expect(down(A)).toBeDisabled();
    await expect(up(A)).toBeFocused(); // the pressed direction ran out, so focus moves to the other one

    await up(C).click();
    await expect.poll(() => names(page)).toEqual([C, B, A]);
    expect(await stored(page)).toEqual([await idOf(request, C), await idOf(request, B), await idOf(request, A)]);
    await page.reload();
    await expect.poll(() => names(page)).toEqual([C, B, A]);
  });

  test("with an unavailable id between them, Move works on the visible order and positions count visible rows only", async ({ page, request }) => {
    const gone = "00000000-0000-4000-8000-0000000000aa";
    const [a, b, c] = [await idOf(request, A), await idOf(request, B), await idOf(request, C)];
    await presetShortlist(page, [a, gone, b, c]);
    await page.goto("/shortlist");
    await expect.poll(() => names(page)).toEqual([A, B, C]);
    await expect(headerLink(page)).toHaveText("Shortlist (4)"); // total saved, hidden included
    await expect(page.getByRole("button", { name: `Move up: ${A}` })).toBeDisabled();
    await expect(page.getByRole("button", { name: `Move down: ${C}` })).toBeDisabled();
    await page.getByRole("button", { name: `Move up: ${B}` }).click();
    await expect.poll(() => names(page)).toEqual([B, A, C]); // the visible order really changed
    await expect(page.getByTestId("shortlist-status")).toHaveText(`Moved ${B} up. Now 1 of 3.`);
    await expect(page.getByRole("button", { name: `Move up: ${B}` })).toBeDisabled();
    await page.getByRole("button", { name: `Move down: ${A}` }).click();
    await expect.poll(() => names(page)).toEqual([B, C, A]);
    await expect(page.getByTestId("shortlist-status")).toHaveText(`Moved ${A} down. Now 3 of 3.`);
    expect((await stored(page)).includes(gone)).toBe(true); // the hidden id is still saved
  });

  test("Remove drops one row, announces it and keeps focus in the list", async ({ page, request }) => {
    await presetShortlist(page, [await idOf(request, A), await idOf(request, B), await idOf(request, C)]);
    await page.goto("/shortlist");
    await expect.poll(() => names(page)).toEqual([A, B, C]);
    await page.getByRole("button", { name: `Remove ${B} from shortlist` }).click();
    await expect.poll(() => names(page)).toEqual([A, C]);
    await expect(page.getByTestId("shortlist-status")).toHaveText(`Removed ${B}. Shortlist has 2.`);
    await expect(page.getByRole("button", { name: `Remove ${C} from shortlist` })).toBeFocused();
    await expect(headerLink(page)).toHaveText("Shortlist (2)");
  });

  test("Clear shortlist asks inline first; Keep leaves it, Yes empties it", async ({ page, request }) => {
    await presetShortlist(page, [await idOf(request, A), await idOf(request, B)]);
    await page.goto("/shortlist");
    await expect.poll(() => names(page)).toEqual([A, B]);
    await page.getByRole("button", { name: "Clear shortlist" }).click();
    const confirm = page.getByTestId("clear-confirm");
    await expect(confirm).toContainText("Remove all 2 saved places from the shortlist?");
    await expect(page.getByRole("dialog")).toHaveCount(0); // inline, not a modal
    await expect(confirm.getByRole("button", { name: "Keep shortlist" })).toBeFocused();
    await confirm.getByRole("button", { name: "Keep shortlist" }).click();
    await expect(confirm).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Clear shortlist" })).toBeFocused(); // not dropped to <body>
    expect(await names(page)).toEqual([A, B]);

    await page.getByRole("button", { name: "Clear shortlist" }).click();
    await page.getByRole("button", { name: "Yes, clear shortlist" }).click();
    const empty = page.getByTestId("shortlist-empty");
    await expect(empty.getByRole("heading", { name: "Your shortlist is empty" })).toBeFocused();
    await expect(empty.getByRole("link", { name: "Back to browse" })).toHaveAttribute("href", "/");
    expect(await stored(page)).toEqual([]);
    await expect(headerLink(page)).toHaveText("Shortlist (0)");
  });

  test("an empty shortlist teaches the next step", async ({ page }) => {
    await page.goto("/shortlist");
    await expect(page.getByRole("heading", { name: "Your shortlist is empty" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Clear shortlist" })).toHaveCount(0);
    await page.getByRole("link", { name: "Back to browse" }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("ids that are no longer candidates are dropped from the display, counted and removable", async ({ page, request }) => {
    const gone = "00000000-0000-4000-8000-0000000000aa";
    await presetShortlist(page, [await idOf(request, A), gone, await idOf(request, B)]);
    await page.goto("/shortlist");
    await expect.poll(() => names(page)).toEqual([A, B]);
    const notice = page.getByTestId("unavailable-notice");
    await expect(notice).toContainText("1 saved place is no longer available");
    await expect(headerLink(page)).toHaveText("Shortlist (3)");
    await notice.getByRole("button", { name: "Remove unavailable" }).click();
    await expect(notice).toHaveCount(0);
    await expect(headerLink(page)).toHaveText("Shortlist (2)");
    expect(await stored(page)).not.toContain(gone);
    expect(await names(page)).toEqual([A, B]);
  });

  test("only unavailable ids: the empty state shows with the notice", async ({ page }) => {
    await presetShortlist(page, ["00000000-0000-4000-8000-0000000000aa", "00000000-0000-4000-8000-0000000000bb"]);
    await page.goto("/shortlist");
    await expect(page.getByTestId("unavailable-notice")).toContainText("2 saved places are no longer available");
    await expect(page.getByTestId("shortlist-empty")).toBeVisible();
  });

  test("a failed load shows an error with Retry, and Retry loads the list", async ({ page, request }) => {
    await presetShortlist(page, [await idOf(request, A)]);
    let fail = true;
    await page.route("**/api/restaurants/by-ids*", async (route) => {
      if (fail) await route.fulfill({ status: 500, json: { error: "internal" } });
      else await route.continue();
    });
    await page.goto("/shortlist");
    await expect(page.getByTestId("error-state")).toContainText("Could not load your shortlist.");
    fail = false;
    await page.getByRole("button", { name: "Retry" }).click();
    await expect.poll(() => names(page)).toEqual([A]);
  });

  test("shows skeleton rows while loading, then the rows", async ({ page, request }) => {
    await presetShortlist(page, [await idOf(request, A)]);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    await page.route("**/api/restaurants/by-ids*", async (route) => {
      await gate;
      await route.continue();
    });
    await page.goto("/shortlist");
    await expect(page.getByTestId("skeleton-row").first()).toBeVisible();
    release();
    await expect.poll(() => names(page)).toEqual([A]);
    await expect(page.getByTestId("skeleton-row")).toHaveCount(0);
  });

  test("a restaurant with Google ratings unavailable still lists (health only)", async ({ page, request }) => {
    await presetShortlist(page, [await idOf(request, A)]);
    await page.route("**/api/restaurants/by-ids*", async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      for (const it of body.items) it.google = { ...it.google, status: "unavailable", rating: null, reviewCount: null, priceTier: null, cuisines: [] };
      await route.fulfill({ response: res, json: body });
    });
    await page.goto("/shortlist");
    await expect.poll(() => names(page)).toEqual([A]);
    await expect(saved(page).first()).toContainText("Ratings unavailable");
  });
});

test.describe("shortlist on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("targets are 44px, controls fit one line and nothing overflows sideways", async ({ page, request }) => {
    await presetShortlist(page, [await idOf(request, A), await idOf(request, B)]);
    await page.goto("/shortlist");
    await expect.poll(() => names(page)).toEqual([A, B]);
    const sizes = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("[id^=move-], [data-remove]")].map((el) => {
        const r = el.getBoundingClientRect();
        return { w: r.width, h: r.height };
      }),
    );
    expect(sizes.length).toBe(6);
    for (const s of sizes) {
      expect(s.h).toBeGreaterThanOrEqual(44);
      expect(s.w).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const tops = await saved(page).first().locator("button").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(1); // the actions stay on one line
  });

  test("the browse header keeps the wordmark, Filters and Shortlist (n) on one line with 44px targets", async ({ page }) => {
    await page.goto("/");
    const mark = page.getByRole("heading", { level: 1, name: "Ask Kevin" });
    const filters = page.getByRole("button", { name: /^Filters/ });
    const link = headerLink(page);
    await expect(link).toBeVisible();
    const [m, f, l] = await Promise.all([mark.boundingBox(), filters.boundingBox(), link.boundingBox()]);
    expect(Math.abs(m!.y + m!.height / 2 - (f!.y + f!.height / 2))).toBeLessThan(6);
    expect(Math.abs(f!.y - l!.y)).toBeLessThan(2);
    expect(l!.height).toBeGreaterThanOrEqual(44);
    expect(l!.x + l!.width).toBeLessThanOrEqual(390 - 12);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test("the Save button is a 44px target on a row", async ({ page }) => {
    await page.goto("/?areas=forsyth");
    const box = await saveIn(rowFor(page, A), A).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(box!.width).toBeGreaterThanOrEqual(44);
  });
});
