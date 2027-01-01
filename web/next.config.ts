import type { NextConfig } from "next";

// cacheComponents and partialPrefetching are left off on purpose. Every screen in
// this prototype reads browser storage, so there is nothing to cache on the server.
// Revisit when Payload is added.
const nextConfig: NextConfig = {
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
