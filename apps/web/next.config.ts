import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
