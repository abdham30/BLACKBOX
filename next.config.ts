import type { NextConfig } from "next";

const config: NextConfig = {
  turbopack: { root: process.cwd() },
  distDir: process.env.BLACKBOX_NEXT_DIST_DIR || ".next",
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default config;
