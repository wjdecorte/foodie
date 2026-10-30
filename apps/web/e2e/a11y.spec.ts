import { seriousViolations } from "./axe";
import { expect, test } from "./fixtures";
import { idOf, presetShortlist } from "./shortlist-helpers";

for (const scheme of ["light", "dark"] as const) {
  test(`browse page has no serious or critical axe violations (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await page.goto("/");
    await expect(page.getByRole("list", { name: "Restaurants" }).getByRole("listitem")).toHaveCount(20);
    expect(await seriousViolations(page)).toEqual([]);
  });

  test(`filters open and with active state have no serious or critical violations (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await page.goto("/?cuisines=italian&priceMin=2&priceMax=3&minGrade=A&minGoogle=4");
    await expect(page.getByRole("list", { name: "Restaurants" }).getByRole("listitem").first()).toBeVisible();
    await page.getByRole("button", { name: /^Cuisine/ }).click();
    expect(await seriousViolations(page)).toEqual([]);
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`shortlist page, empty and populated, has no serious or critical axe violations (${scheme})`, async ({ page, request }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await page.goto("/shortlist");
    await expect(page.getByRole("heading", { name: "Your shortlist is empty" })).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);

    const ids = [await idOf(request, "Cumming Square Osteria"), await idOf(request, "Sawnee Taco Bar"), "00000000-0000-4000-8000-0000000000aa"];
    await presetShortlist(page, ids);
    await page.goto("/shortlist");
    await expect(page.getByRole("list", { name: "Saved restaurants" }).getByRole("listitem")).toHaveCount(2);
    await expect(page.getByTestId("unavailable-notice")).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
    await page.getByRole("button", { name: "Clear shortlist" }).click();
    expect(await seriousViolations(page)).toEqual([]);
  });

  test(`browse with saved rows and the detail page have no serious or critical axe violations (${scheme})`, async ({ page, request }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    const id = await idOf(request, "Cumming Square Osteria");
    await presetShortlist(page, [id]);
    await page.goto("/?areas=forsyth");
    await expect(page.getByRole("button", { name: "Remove Cumming Square Osteria from shortlist" })).toHaveAttribute("aria-pressed", "true");
    expect(await seriousViolations(page)).toEqual([]);
    await page.goto(`/restaurants/${id}`);
    await expect(page.getByRole("heading", { level: 1, name: "Cumming Square Osteria" })).toBeVisible();
    await expect(page.locator('[data-slot="save"]').getByRole("button", { name: /^Remove/ })).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
  });
}
