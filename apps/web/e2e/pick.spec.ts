import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { seriousViolations } from "./axe";
import { SEED } from "./seed-data";

/*
 * "Pick one for me" on the seeded data. `?areas=dunwoody` has exactly six restaurants, so six picks
 * exhaust it. Requests to /api/restaurants/pick are recorded to prove what `exclude` carries.
 */

const DUNWOODY = SEED.filter((r) => r.area === "dunwoody");
const pickButton = (page: Page) => page.getByRole("button", { name: "Pick one for me" });
const panel = (page: Page) => page.getByTestId("pick-panel");
const heading = (page: Page) => page.getByRole("heading", { name: "Kevin says" });
const resultName = (page: Page) => panel(page).getByRole("heading", { level: 3 });
const notThis = (page: Page) => page.getByRole("button", { name: "Not this one" });

function recordPicks(page: Page): { excludes: (string | null)[] } {
  const log = { excludes: [] as (string | null)[] };
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.pathname === "/api/restaurants/pick") log.excludes.push(u.searchParams.get("exclude"));
  });
  return log;
}
const idFromHref = async (loc: Locator) => (await loc.getAttribute("href"))!.split("/").pop()!;
const shownId = (page: Page) => idFromHref(panel(page).getByRole("heading", { level: 3 }).getByRole("link"));

test.describe("Pick one for me (desktop)", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("sits top right of the list column and opens an inline panel, not a dialog", async ({ page }) => {
    await page.goto("/?areas=dunwoody");
    await expect(page.getByRole("list", { name: "Restaurants" }).getByRole("listitem")).toHaveCount(6);
    const btn = pickButton(page);
    const heading2 = page.getByRole("heading", { name: "Restaurants", level: 2 });
    const hb = (await heading2.boundingBox())!;
    const bb = (await btn.boundingBox())!;
    expect(Math.abs(bb.y + bb.height / 2 - (hb.y + hb.height / 2))).toBeLessThan(12); // same row as the heading
    expect(bb.x).toBeGreaterThan(hb.x + hb.width); // to its right
    expect(bb.height).toBeGreaterThanOrEqual(44);

    await btn.click();
    await expect(panel(page)).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(resultName(page)).toBeVisible();
    // the list is still there and reachable beneath the panel
    await expect(page.getByRole("list", { name: "Restaurants" }).getByRole("listitem")).toHaveCount(6);
  });

  test("never repeats until every match was shown, then says so; Start over begins again", async ({ page }) => {
    const log = recordPicks(page);
    await page.goto("/?areas=dunwoody");
    await expect(page.getByRole("list", { name: "Restaurants" }).getByRole("listitem")).toHaveCount(6);
    await pickButton(page).click();
    const seen: string[] = [];
    const seenIds: string[] = [];
    for (let i = 0; i < 6; i++) {
      await expect(resultName(page)).toBeVisible();
      await expect(heading(page)).toBeFocused();
      const name = (await resultName(page).innerText()).trim();
      seen.push(name);
      seenIds.push(await shownId(page));
      if (i < 5) await notThis(page).click();
    }
    expect(new Set(seen).size).toBe(6);
    expect([...seen].sort()).toEqual(DUNWOODY.map((r) => r.name).sort());

    await notThis(page).click();
    const done = page.getByTestId("pick-exhausted");
    await expect(done).toContainText("That's every match — start over");
    await expect(heading(page)).toBeFocused();
    await expect(page.getByRole("status").filter({ hasText: "That's every match" })).toHaveText("That's every match");

    // exclude: absent at first, then exactly the ids already shown, in order
    expect(log.excludes).toHaveLength(7);
    expect(log.excludes[0]).toBeNull();
    for (let i = 1; i < 7; i++) expect(log.excludes[i]).toBe(seenIds.slice(0, i).join(","));

    await done.getByRole("button", { name: "Start over" }).click();
    await expect(resultName(page)).toBeVisible();
    expect(log.excludes).toHaveLength(8);
    expect(log.excludes[7]).toBeNull(); // the session started over
    expect(seen).toContain((await resultName(page).innerText()).trim());
  });

  test("an empty filter set explains which filters to relax, and clearing one closes the session", async ({ page }) => {
    const log = recordPicks(page);
    await page.goto("/?areas=dunwoody&cuisines=thai");
    await expect(page.getByTestId("empty-state")).toBeVisible();
    await pickButton(page).click();
    const none = page.getByTestId("pick-nomatch");
    await expect(none).toContainText("No restaurants match these filters");
    await expect(none).toContainText("Filters in use: Area, Cuisine");
    await expect(heading(page)).toBeFocused();
    expect(log.excludes).toEqual([null]);
    await none.getByRole("button", { name: "Clear Cuisine" }).click();
    await expect(panel(page)).toHaveCount(0); // any filter change resets the session
    await expect(pickButton(page)).toBeFocused(); // focus did not drop to <body>
    await expect(page.getByRole("list", { name: "Restaurants" }).getByRole("listitem")).toHaveCount(6);
  });

  test("no filters on an empty database says there is nothing to pick", async ({ page }) => {
    await page.route("**/api/restaurants/pick*", (route) => route.fulfill({ json: { item: null, searchedAll: true } }));
    await page.goto("/");
    await pickButton(page).click();
    await expect(page.getByTestId("pick-nomatch")).toContainText("There are no restaurants in the list yet.");
  });

  test("changing a filter resets the session: the panel closes and exclude starts over", async ({ page }) => {
    const log = recordPicks(page);
    await page.goto("/?areas=dunwoody");
    await pickButton(page).click();
    await expect(resultName(page)).toBeVisible();
    await notThis(page).click();
    await expect(resultName(page)).toBeVisible();
    expect(log.excludes).toHaveLength(2);
    expect(log.excludes[1]).not.toBeNull();

    await page.getByRole("tab", { name: "Cobb" }).click();
    await expect(panel(page)).toHaveCount(0);
    await pickButton(page).click();
    await expect(resultName(page)).toBeVisible();
    expect(log.excludes).toHaveLength(3);
    expect(log.excludes[2]).toBeNull();
  });

  test("the pick uses the current filters (and ignores sort)", async ({ page }) => {
    const urls: string[] = [];
    page.on("request", (r) => {
      if (new URL(r.url()).pathname === "/api/restaurants/pick") urls.push(new URL(r.url()).search);
    });
    await page.goto("/?cuisines=italian&priceMin=2&priceMax=3&minGrade=A&sort=price");
    await pickButton(page).click();
    await expect(resultName(page)).toBeVisible();
    const q = new URLSearchParams(urls[0]);
    expect(q.get("cuisines")).toBe("italian");
    expect(q.get("priceMin")).toBe("2");
    expect(q.get("priceMax")).toBe("3");
    expect(q.get("minGrade")).toBe("A");
    expect(q.has("sort")).toBe(false);
    // the result honours the filters
    await expect(panel(page).getByTestId("cuisine-tag")).toHaveText(["Italian"]);
  });

  test("near me coordinates reach the pick exactly as they reach the list", async ({ page, context }) => {
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: 34.0712, longitude: -84.2987 });
    const urls: string[] = [];
    page.on("request", (r) => {
      const u = new URL(r.url());
      if (u.pathname === "/api/restaurants/pick" || u.pathname === "/api/restaurants") urls.push(u.pathname + u.search);
    });
    await page.goto("/");
    await page.getByRole("button", { name: /Near me/ }).first().click();
    await expect.poll(() => urls.some((u) => u.startsWith("/api/restaurants?") && u.includes("near="))).toBe(true);
    await pickButton(page).click();
    await expect(resultName(page)).toBeVisible();
    const listNear = new URLSearchParams(urls.filter((u) => u.startsWith("/api/restaurants?")).pop()!.split("?")[1]).get("near");
    const pickNear = new URLSearchParams(urls.find((u) => u.startsWith("/api/restaurants/pick"))!.split("?")[1]).get("near");
    expect(pickNear).toBe(listNear);
    expect(pickNear).toBe("34.07,-84.3,5");
  });

  test("the result row has Save, View details and Not this one; Close returns focus to the Pick button", async ({ page }) => {
    await page.goto("/?areas=dunwoody");
    const btn = pickButton(page);
    await btn.click();
    await expect(resultName(page)).toBeVisible();
    const name = (await resultName(page).innerText()).trim();

    const save = panel(page).getByRole("button", { name: `Save ${name} to shortlist` });
    await save.click();
    await expect(panel(page).getByRole("button", { name: `Saved ${name}, remove from shortlist` })).toHaveText("Saved");
    await expect(page.getByTestId("shortlist-link")).toHaveText("Shortlist (1)");
    // the same restaurant in the list below reads as saved too
    await expect(page.getByRole("list", { name: "Restaurants" }).getByRole("button", { name: `Saved ${name}, remove from shortlist` })).toBeVisible();

    const details = panel(page).getByRole("link", { name: `View details: ${name}` });
    await expect(details).toHaveText("View details");
    await expect(details).toHaveAttribute("href", /\/restaurants\/[0-9a-f-]{36}$/);

    await panel(page).getByRole("button", { name: "Close" }).click();
    await expect(panel(page)).toHaveCount(0);
    await expect(btn).toBeFocused();
  });

  test("keyboard only: Pick, Save, then View details", async ({ page }) => {
    await page.goto("/?areas=dunwoody");
    await expect(page.getByRole("list", { name: "Restaurants" }).getByRole("listitem")).toHaveCount(6);
    await pickButton(page).focus();
    await page.keyboard.press("Enter");
    await expect(heading(page)).toBeFocused();
    const name = (await resultName(page).innerText()).trim();
    const tabTo = async (target: Locator) => {
      for (let i = 0; i < 14; i++) {
        await page.keyboard.press("Tab");
        if (await target.evaluate((el) => el === document.activeElement)) return;
      }
      throw new Error("not reachable by Tab");
    };
    await tabTo(panel(page).getByRole("button", { name: `Save ${name} to shortlist` }));
    await page.keyboard.press("Space");
    await expect(panel(page).getByRole("button", { name: `Saved ${name}, remove from shortlist` })).toHaveText("Saved");
    await tabTo(panel(page).getByRole("button", { name: "Not this one" }));
    await page.keyboard.press("Tab");
    await expect(panel(page).getByRole("link", { name: /^View details/ })).toBeFocused();
    const href = await idFromHref(panel(page).getByRole("link", { name: /^View details/ }));
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/restaurants/${href}$`));
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    await expect(page.locator('[data-slot="save"]').getByRole("button", { name: `Saved ${name}, remove from shortlist` })).toHaveText("Saved");
  });

  test("shows a skeleton row while picking and an error with Retry that does not repeat anyone", async ({ page }) => {
    const log = recordPicks(page);
    await page.goto("/?areas=dunwoody");
    await pickButton(page).click();
    await expect(resultName(page)).toBeVisible();
    const first = await shownId(page);

    let mode: "hold" | "fail" | "pass" = "hold";
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    await page.route("**/api/restaurants/pick*", async (route) => {
      if (mode === "hold") {
        await gate;
        await route.continue();
      } else if (mode === "fail") await route.fulfill({ status: 500, json: { error: "internal" } });
      else await route.continue();
    });
    await notThis(page).click();
    await expect(panel(page).getByTestId("skeleton-row")).toBeVisible();
    release();
    await expect(resultName(page)).toBeVisible();

    mode = "fail";
    await notThis(page).click();
    await expect(page.getByTestId("pick-error")).toContainText("Could not pick a restaurant.");
    mode = "pass";
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(resultName(page)).toBeVisible();
    // the failed attempt and the retry both excluded the same two shown ids; neither was first again
    const last = log.excludes[log.excludes.length - 1]!.split(",");
    expect(last).toHaveLength(2);
    expect(last[0]).toBe(first);
    expect(await shownId(page)).not.toBe(first);
  });

  test("a search that ran out of time offers Try again", async ({ page }) => {
    let calls = 0;
    await page.route("**/api/restaurants/pick*", async (route) => {
      if (calls++ === 0) await route.fulfill({ json: { item: null, searchedAll: false } });
      else await route.continue();
    });
    await page.goto("/?areas=dunwoody");
    await pickButton(page).click();
    await expect(page.getByTestId("pick-unsure")).toContainText("Couldn't find one — try again");
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(resultName(page)).toBeVisible();
  });

  test("works with Google ratings unavailable", async ({ page }) => {
    await page.route("**/api/restaurants/pick*", async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      body.item.google = { ...body.item.google, status: "unavailable", rating: null, reviewCount: null, priceTier: null, cuisines: [] };
      await route.fulfill({ response: res, json: body });
    });
    await page.goto("/?areas=dunwoody");
    await pickButton(page).click();
    await expect(resultName(page)).toBeVisible();
    await expect(panel(page)).toContainText("Ratings unavailable");
    await expect(panel(page).getByRole("button", { name: /^Save / })).toBeVisible();
  });
});

test.describe("the reveal motion", () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  const anim = (loc: Locator) =>
    loc.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { name: cs.animationName, duration: cs.animationDuration, timing: cs.animationTimingFunction, transition: cs.transitionProperty };
    });

  test("is one short exponential ease-out of opacity and transform", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/?areas=dunwoody");
    await pickButton(page).click();
    const a = await anim(panel(page));
    expect(a.name).toBe("ak-reveal");
    expect(parseFloat(a.duration) * (a.duration.endsWith("ms") ? 1 : 1000)).toBeLessThanOrEqual(250);
    expect(a.timing).toBe("cubic-bezier(0.16, 1, 0.3, 1)");
    const keyframes = await page.evaluate(() => {
      for (const sheet of document.styleSheets)
        for (const rule of sheet.cssRules) {
          const find = (r: CSSRule): string | null => {
            if (r instanceof CSSKeyframesRule && r.name === "ak-reveal") return [...r.cssRules].map((k) => k.cssText).join(" ");
            if ("cssRules" in r) for (const c of (r as CSSGroupingRule).cssRules) { const f = find(c); if (f) return f; }
            return null;
          };
          const f = find(rule);
          if (f) return f;
        }
      return "";
    });
    expect(keyframes).toMatch(/opacity/);
    expect(keyframes).toMatch(/transform/);
    expect(keyframes).not.toMatch(/height|width|margin|top|left/);
  });

  test("does not exist under prefers-reduced-motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/?areas=dunwoody");
    await pickButton(page).click();
    await expect(resultName(page)).toBeVisible();
    for (const loc of [panel(page), panel(page).getByRole("list"), pickButton(page), panel(page).getByRole("button", { name: "Not this one" })]) {
      const a = await anim(loc);
      expect(a.name).toBe("none");
      expect(parseFloat(a.duration)).toBeLessThanOrEqual(0.001);
    }
  });
});

test.describe("Pick one for me (phone)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("is a persistent 44px+ thumb-reach button in an opaque bottom bar that hides no row content", async ({ page }) => {
    await page.goto("/");
    const rows = page.getByRole("list", { name: "Restaurants" }).getByRole("listitem");
    await expect(rows).toHaveCount(20);
    const btn = pickButton(page);
    const bar = page.getByTestId("pick-bar");
    const box = (await btn.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.y + box.height).toBeLessThanOrEqual(844);
    expect(box.x + box.width).toBeLessThanOrEqual(390 - 8);
    expect(box.x).toBeGreaterThan(390 / 4); // right-aligned: the bottom-left corner stays clear
    expect(box.y).toBeGreaterThan(844 / 2); // lower half: within thumb reach
    // persistent: same place after scrolling
    await page.mouse.wheel(0, 1500);
    await expect.poll(async () => (await btn.boundingBox())!.y).toBe(box.y);
    // opaque: it paints a solid surface over the rows that scroll beneath it
    const bg = await bar.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bg).not.toBe("rgba(0, 0, 0, 0)");
    // scrolled to the end, the last control (Load more) stays clear of the bar
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const more = page.getByRole("button", { name: "Load more" });
    const mb = (await more.boundingBox())!;
    const barBox = (await bar.boundingBox())!;
    expect(mb.y + mb.height).toBeLessThanOrEqual(barBox.y);
  });

  test("Focus Not Obscured: tabbing through rows never leaves a focused control under the bar; the viewport does not opt into cover", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("list", { name: "Restaurants" }).getByRole("listitem")).toHaveCount(20);
    // viewport-fit=cover is deliberately NOT set: it would put the header and content under a notch or status bar
    // unless every page shell also handled the top/left/right safe-area insets (see README).
    expect(await page.locator('meta[name="viewport"]').getAttribute("content")).not.toContain("viewport-fit");
    const barTop = (await page.getByTestId("pick-bar").boundingBox())!.y;
    await pickButton(page).focus();
    let checked = 0;
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press("Tab");
      const r = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement;
        if (!el || el.closest("[data-testid=pick-bar]") || !el.closest("[role=tabpanel]")) return null;
        const b = el.getBoundingClientRect();
        return { top: b.top, bottom: b.bottom, name: el.getAttribute("aria-label") ?? el.textContent };
      });
      if (!r) continue;
      checked++;
      expect(r.bottom, `${r.name} is under the bar`).toBeLessThanOrEqual(barTop + 0.5);
    }
    expect(checked).toBeGreaterThan(15);
  });

  test("the panel opens at the top of the list and the result is announced", async ({ page }) => {
    await page.goto("/?areas=dunwoody");
    await page.mouse.wheel(0, 400);
    await pickButton(page).click();
    await expect(heading(page)).toBeFocused();
    await expect(heading(page)).toBeInViewport();
    await expect(page.getByRole("status").filter({ hasText: "Kevin says:" })).toContainText("Kevin says: ");
    const name = (await resultName(page).innerText()).trim();
    await expect(page.getByRole("status").filter({ hasText: "Kevin says:" })).toHaveText(`Kevin says: ${name}`);
  });

  test("is not offered on the Map tab", async ({ page }) => {
    await page.goto("/?areas=dunwoody");
    await expect(pickButton(page)).toBeVisible(); // on the List tab
    await page.getByRole("group", { name: "View" }).getByRole("button", { name: "Map" }).click();
    await expect(pickButton(page)).toBeHidden();
  });
});

test.describe("axe with the panel open", () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  for (const scheme of ["light", "dark"] as const) {
    test(`browse with a pick result (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await page.goto("/?areas=dunwoody");
      await pickButton(page).click();
      await expect(resultName(page)).toBeVisible();
      await panel(page).getByRole("button", { name: /^Save / }).click();
      expect(await seriousViolations(page)).toEqual([]);
    });
    test(`browse with the exhausted and no-match panels (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await page.route("**/api/restaurants/pick*", (route) => route.fulfill({ json: { item: null, searchedAll: true } }));
      await page.goto("/?areas=dunwoody&cuisines=thai");
      await pickButton(page).click();
      await expect(page.getByTestId("pick-nomatch")).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);
    });
  }
});
