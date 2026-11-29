import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  output: "export",
  // Emit `docs/index.html` instead of `docs.html` so any static host (or a
  // plain file server) serves /docs without URL-rewrite rules.
  trailingSlash: true,
  turbopack: { root: __dirname },
};

export default nextConfig;
