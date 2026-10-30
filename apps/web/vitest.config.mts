import { defineConfig } from "vitest/config";

// Lib tests are pure TypeScript (no DOM). The coverage floor (80%) applies to src/lib/** only;
// components are covered by the Playwright e2e suite.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    passWithNoTests: true,
    coverage: {
      provider: "v8",
      include: ["src/lib/**/*.ts"],
      exclude: ["src/lib/**/*.test.ts"],
      reporter: ["text", "lcov"],
      thresholds: { lines: 80, functions: 80, branches: 80, statements: 80 },
    },
  },
});
