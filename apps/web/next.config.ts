import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A second dev server (the test mode below) builds into its own folder.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Shared logic from the monorepo (plain TypeScript, compiled with the app).
  transpilePackages: ["@accent-quest/core"],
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
