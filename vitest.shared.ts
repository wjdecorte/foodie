import { defineConfig } from "vitest/config";

/** Shared Vitest config; `threshold` is the per-package coverage floor (percent). */
export function packageConfig(threshold: number) {
  return defineConfig({
    test: {
      include: ["src/**/*.test.ts"],
      passWithNoTests: true,
      coverage: {
        provider: "v8",
        include: ["src/**/*.ts"],
        exclude: ["src/**/*.test.ts", "src/index.ts"],
        reporter: ["text", "lcov"],
        thresholds: {
          lines: threshold,
          functions: threshold,
          branches: threshold,
          statements: threshold,
        },
      },
    },
  });
}
