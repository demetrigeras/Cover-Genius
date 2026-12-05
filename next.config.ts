import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Strict mode runs effects twice in development, which would create two XCover offers per page load.
  reactStrictMode: false,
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
