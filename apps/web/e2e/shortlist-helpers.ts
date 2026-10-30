import type { APIRequestContext, Page } from "@playwright/test";
import { SEED, type SeedRestaurant } from "./seed-data";

export const KEY = "ask-kevin:shortlist:v1";

export const seed = (name: string): SeedRestaurant => {
  const r = SEED.find((s) => s.name === name);
  if (!r) throw new Error(`no seed row ${name}`);
  return r;
};

const idCache = new Map<string, string>();
/** The establishment id of a seeded restaurant, through the real API. */
export async function idOf(request: APIRequestContext, name: string): Promise<string> {
  const hit = idCache.get(name);
  if (hit) return hit;
  const r = seed(name);
  const res = await request.get(`/api/restaurants?areas=${r.area}&limit=50`);
  const body = (await res.json()) as { items: { establishment: { id: string; name: string } }[] };
  for (const it of body.items) idCache.set(it.establishment.name, it.establishment.id);
  const id = idCache.get(name);
  if (!id) throw new Error(`no API row for ${name}`);
  return id;
}

/** Pre-populates the stored shortlist before any page script runs (a fresh browser context per test, so it is isolated). */
export async function presetShortlist(page: Page, ids: string[]): Promise<void> {
  await page.addInitScript(
    ({ key, value }) => {
      if (!window.localStorage.getItem(key + ":init-done")) {
        window.localStorage.setItem(key, value);
        window.localStorage.setItem(key + ":init-done", "1");
      }
    },
    { key: KEY, value: JSON.stringify(ids) },
  );
}

/** Storage throws on every access, like a locked-down browser. Default: both localStorage and sessionStorage. */
export async function blockStorage(page: Page, which: "localStorage" | "both" = "both"): Promise<void> {
  await page.addInitScript((w) => {
    const names = w === "both" ? ["localStorage", "sessionStorage"] : ["localStorage"];
    for (const n of names) {
      Object.defineProperty(window, n, {
        get() {
          throw new DOMException("The operation is insecure.", "SecurityError");
        },
      });
    }
  }, which);
}

/** localStorage reads work but every write throws (quota full, some private modes). sessionStorage is untouched. */
export async function makeLocalStorageUnwritable(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const realSet = Storage.prototype.setItem;
    Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
      if (this === window.localStorage) throw new DOMException("Quota exceeded", "QuotaExceededError");
      realSet.call(this, key, value);
    };
  });
}
