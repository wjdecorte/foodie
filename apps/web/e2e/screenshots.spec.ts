import { test } from "./fixtures";

// Not part of the suite's assertions: `SHOTS_DIR=/abs/dir pnpm test:e2e e2e/screenshots.spec.ts` saves review screenshots.
const dir = process.env["SHOTS_DIR"];
test.skip(!dir, "set SHOTS_DIR to capture screenshots");

const views = [
  { name: "desktop-1280x800", viewport: { width: 1280, height: 800 } },
  { name: "phone-390x844", viewport: { width: 390, height: 844 } },
] as const;

for (const v of views) {
  for (const scheme of ["light", "dark"] as const) {
    test(`${v.name} ${scheme}`, async ({ page }) => {
      await page.setViewportSize(v.viewport);
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await page.goto("/");
      await page.getByRole("list", { name: "Restaurants" }).getByRole("listitem").first().waitFor();
      await page.screenshot({ path: `${dir}/${v.name}-${scheme}-browse.png` });

      await page.goto("/?cuisines=italian&priceMin=2&priceMax=3&minGrade=A");
      await page.getByRole("list", { name: "Restaurants" }).getByRole("listitem").first().waitFor();
      await page.screenshot({ path: `${dir}/${v.name}-${scheme}-filtered.png` });

      // Row states: a Fail average, an unmatched place with no inspection, and an open disclosure.
      await page.goto("/?areas=cobb");
      await page.getByRole("list", { name: "Restaurants" }).getByRole("listitem").first().waitFor();
      await page.locator("summary").first().click();
      await page.screenshot({ path: `${dir}/${v.name}-${scheme}-disclosure.png` });
      await page.goto("/?areas=cherokee");
      await page.getByRole("list", { name: "Restaurants" }).getByRole("listitem").first().waitFor();
      await page.screenshot({ path: `${dir}/${v.name}-${scheme}-no-inspection.png` });

      if (v.name.startsWith("desktop")) {
        await page.goto("/?cuisines=italian&priceMin=2&priceMax=3&minGrade=A");
        await page.getByRole("list", { name: "Restaurants" }).getByRole("listitem").first().waitFor();
        await page.getByRole("button", { name: /^Cuisine/ }).click();
        await page.screenshot({ path: `${dir}/${v.name}-${scheme}-cuisine-popover.png` });
      } else {
        await page.getByRole("button", { name: /^Filters/ }).click();
        await page.getByRole("dialog", { name: "Filters" }).waitFor();
        await page.screenshot({ path: `${dir}/${v.name}-${scheme}-filters-sheet.png` });
      }
    });
  }
}
