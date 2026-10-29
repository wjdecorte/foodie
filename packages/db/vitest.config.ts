import { defineConfig, mergeConfig } from "vitest/config";
import { packageConfig } from "../../vitest.shared.ts";

export default mergeConfig(
  packageConfig(80),
  defineConfig({
    test: {
      include: ["test/**/*.test.ts", "src/**/*.test.ts"],
      testTimeout: 60_000,
      hookTimeout: 180_000,
    },
  }),
);
