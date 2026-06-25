import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  output: "standalone",
  // Point file-tracing at the monorepo root so Next.js does not warn about
  // multiple lockfiles when the webapp is nested inside the monorepo.
  outputFileTracingRoot: path.join(__dirname, ".."),
};

export default nextConfig;
