import { seriousViolations } from "./axe";
import { expect, test } from "./fixtures";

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
