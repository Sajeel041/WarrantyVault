import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  agentRules: false,
  devIndicators: false,
  outputFileTracingExcludes: { "/**": ["./.warrantyvault-private/**"] },
};

export default nextConfig;
