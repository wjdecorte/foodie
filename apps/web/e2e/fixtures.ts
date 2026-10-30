import { test as base, expect } from "@playwright/test";

/**
 * The server's port is chosen at run time (global setup), after the config was evaluated, so the
 * base URL comes from E2E_BASE_URL rather than `use.baseURL`.
 */
export const test = base.extend({
  baseURL: async ({}, provide) => {
    await provide(process.env["E2E_BASE_URL"]);
  },
});
export { expect };
