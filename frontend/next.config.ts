import type { NextConfig } from "next";

const djangoUrl = (process.env.DJANGO_API_URL || "http://127.0.0.1:8000")
  .replace(/\/$/, "");

const config: NextConfig = {
  agentRules: false,
  devIndicators: false,
  skipTrailingSlashRedirect: true,
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${djangoUrl}/api/:path*/` }];
  },
};

export default config;
