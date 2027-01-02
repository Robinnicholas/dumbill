import { withPayload } from "@payloadcms/next/withPayload";
import type { NextConfig } from "next";

// cacheComponents is left off on purpose. The public pages read browser storage
// and the back office reads the signed-in user's gym on every request.
const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      // Tailwind runs on the public site's stylesheet only. The back office has
      // its own CSS and Payload ships its own, and neither may pass through it.
      "*.css": {
        condition: { path: /^src\/app\/\(frontend\)\// },
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default withPayload(nextConfig);
