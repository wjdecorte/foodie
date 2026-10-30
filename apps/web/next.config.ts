import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // The e2e suite runs its own dev server in a separate directory so it never fights a developer's `next dev`.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // e2e-only: the Next dev toast can overlay controls under test. Production behaviour is unchanged.
  ...(process.env.ASK_KEVIN_E2E === "1" ? { devIndicators: false as const } : {}),
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
