import { test as base, expect } from "@playwright/test";
import { failGoogleMaps, installFakeGoogleMaps } from "./fake-google-maps";

type Options = {
  /** Which Maps JS API the page gets: the fake script (default), a failing request, or the real network (never used). */
  mapsMode: "fake" | "fail";
  /** "keyed" = the e2e server built with NEXT_PUBLIC_GOOGLE_MAPS_API_KEY; "nokey" = a second server without it. */
  server: "keyed" | "nokey";
};
type Fixtures = {
  /** Requests the page made to Google hosts (should be empty without a key). */
  googleRequests: () => string[];
};

const requestLogs = new WeakMap<object, () => string[]>();

/**
 * The servers' ports are chosen at run time (global setup), after the config was evaluated, so the
 * base URL comes from E2E_BASE_URL / E2E_BASE_URL_NOKEY rather than `use.baseURL`.
 *
 * Every page gets the fake Google Maps script by default, so no spec ever reaches the real
 * Google network (the keyed server would otherwise try to load it).
 */
export const test = base.extend<Options & Fixtures>({
  mapsMode: ["fake", { option: true }],
  server: ["keyed", { option: true }],
  baseURL: async ({ server }, provide) => {
    await provide(process.env[server === "nokey" ? "E2E_BASE_URL_NOKEY" : "E2E_BASE_URL"]);
  },
  // Overridden so the interception is in place before any navigation, in every spec.
  page: async ({ page, mapsMode }, provide) => {
    const { requests } = mapsMode === "fail" ? await failGoogleMaps(page) : await installFakeGoogleMaps(page);
    requestLogs.set(page, requests);
    await provide(page);
  },
  googleRequests: async ({ page }, provide) => {
    await provide(requestLogs.get(page)!);
  },
});
export { expect };
