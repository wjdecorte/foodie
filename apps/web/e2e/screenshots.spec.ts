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

      // The map (fake Google Maps stub) with one restaurant selected, plus the selected row.
      await page.goto("/");
      await page.getByRole("list", { name: "Restaurants" }).getByRole("listitem").first().waitFor();
      if (v.name.startsWith("phone")) await page.getByRole("group", { name: "View" }).getByRole("button", { name: "Map" }).click();
      const map = page.getByRole("region", { name: "Map" });
      await map.getByRole("button", { name: /, Google rating / }).first().waitFor();
      await map.getByRole("button", { name: /, Google rating / }).nth(4).dispatchEvent("click");
      await page.waitForTimeout(1000);
      await page.screenshot({ path: `${dir}/${v.name}-${scheme}-map.png` });
      if (v.name.startsWith("phone")) {
        await page.getByRole("group", { name: "View" }).getByRole("button", { name: "List" }).click();
        await page.waitForTimeout(500);
        await page.screenshot({ path: `${dir}/${v.name}-${scheme}-map-selected-row.png` });
      }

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

// Task 18: the restaurant detail page (graded, no inspection, Fail, not found), full page.
const detailShots = [
  { file: "graded", area: "cobb", name: "Cobb Parkway Thai" },
  { file: "no-inspection", area: "cherokee", name: "Ball Ground Biscuit Co." },
  { file: "fail", area: "cobb", name: "Austell Road Tacos" },
] as const;
for (const v of views) {
  for (const scheme of ["light", "dark"] as const) {
    test(`detail ${v.name} ${scheme}`, async ({ page, request }) => {
      await page.setViewportSize(v.viewport);
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      for (const s of detailShots) {
        const res = await request.get(`/api/restaurants?areas=${s.area}`);
        const items = ((await res.json()) as { items: { establishment: { id: string; name: string } }[] }).items;
        const id = items.find((i) => i.establishment.name === s.name)!.establishment.id;
        await page.goto(`/restaurants/${id}`);
        await page.getByRole("heading", { level: 1, name: s.name }).waitFor();
        await page.waitForTimeout(1200);
        await page.screenshot({ path: `${dir}/detail-${s.file}-${v.name}-${scheme}.png`, fullPage: true });
      }
      await page.goto("/restaurants/not-a-uuid");
      await page.getByRole("heading", { name: "Restaurant not found" }).waitFor();
      await page.screenshot({ path: `${dir}/detail-not-found-${v.name}-${scheme}.png`, fullPage: true });
    });
  }
}

// Task 19: Save / Saved rows, the Pick reveal (result, exhausted, empty) and the shortlist page.
for (const v of views) {
  for (const scheme of ["light", "dark"] as const) {
    test(`shortlist and pick ${v.name} ${scheme}`, async ({ page, request }) => {
      await page.setViewportSize(v.viewport);
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      const list = page.getByRole("list", { name: "Restaurants" }).getByRole("listitem");
      const idOf = async (name: string) => {
        const res = await request.get("/api/restaurants?areas=dunwoody&limit=50");
        const body = (await res.json()) as { items: { establishment: { id: string; name: string } }[] };
        return body.items.find((i) => i.establishment.name === name)!.establishment.id;
      };

      await page.goto("/?areas=dunwoody");
      await list.first().waitFor();
      await page.getByRole("button", { name: /^Save Dunwoody Village Trattoria/ }).click();
      await page.getByRole("button", { name: /^Save Perimeter Ramen Bar/ }).click();
      await page.mouse.move(0, 0);
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${dir}/${v.name}-${scheme}-rows-saved.png` });

      await page.getByRole("button", { name: "Pick one for me" }).click();
      await page.getByTestId("pick-panel").getByRole("heading", { level: 3 }).waitFor();
      await page.screenshot({ path: `${dir}/${v.name}-${scheme}-pick-result.png` });
      for (let i = 0; i < 5; i++) {
        await page.getByRole("button", { name: "Not this one" }).click();
        await page.getByTestId("pick-panel").getByRole("heading", { level: 3 }).waitFor();
      }
      await page.getByRole("button", { name: "Not this one" }).click();
      await page.getByTestId("pick-exhausted").waitFor();
      await page.screenshot({ path: `${dir}/${v.name}-${scheme}-pick-exhausted.png` });

      await page.goto("/?areas=dunwoody&cuisines=thai");
      await page.getByTestId("empty-state").waitFor();
      await page.getByRole("button", { name: "Pick one for me" }).click();
      await page.getByTestId("pick-nomatch").waitFor();
      await page.screenshot({ path: `${dir}/${v.name}-${scheme}-pick-empty.png` });

      const ids = [await idOf("Dunwoody Village Trattoria"), await idOf("Perimeter Ramen Bar"), await idOf("Georgetown Taqueria")];
      await page.evaluate((i) => window.localStorage.setItem("ask-kevin:shortlist:v1", JSON.stringify(i)), [ids[0], "00000000-0000-4000-8000-0000000000aa", ids[1], ids[2]]);
      await page.goto("/shortlist");
      await page.getByRole("list", { name: "Saved restaurants" }).getByRole("listitem").first().waitFor();
      await page.screenshot({ path: `${dir}/${v.name}-${scheme}-shortlist-hidden-id.png` });
      await page.evaluate((i) => window.localStorage.setItem("ask-kevin:shortlist:v1", JSON.stringify(i)), ids);
      await page.goto("/shortlist");
      await page.getByRole("list", { name: "Saved restaurants" }).getByRole("listitem").first().waitFor();
      await page.screenshot({ path: `${dir}/${v.name}-${scheme}-shortlist.png` });
      await page.getByRole("button", { name: "Clear shortlist" }).click();
      await page.screenshot({ path: `${dir}/${v.name}-${scheme}-shortlist-confirm.png` });
      await page.getByRole("button", { name: "Yes, clear shortlist" }).click();
      await page.screenshot({ path: `${dir}/${v.name}-${scheme}-shortlist-empty.png` });

      await page.goto(`/restaurants/${ids[0]}`);
      await page.getByRole("heading", { level: 1 }).waitFor();
      await page.getByRole("button", { name: /^Save / }).click();
      await page.screenshot({ path: `${dir}/${v.name}-${scheme}-detail-saved.png` });
    });
  }
}
