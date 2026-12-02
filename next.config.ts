import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["postgres", "playwright-core"],
  experimental: {
    // Photo uploads (up to 15 photos per business).
    serverActions: { bodySizeLimit: "80mb" },
  },
};

export default nextConfig;
