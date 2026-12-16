import type { NextConfig } from "next";
import { bearerLinkHeaders, securityHeaders } from "./lib/securityHeaders";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Amplify injects these at build time; both are safe for browser code (RLS enforces access).
  env: {
    AMPLIFY_BACKEND_URL: process.env.AMPLIFY_BACKEND_URL,
    AMPLIFY_BACKEND_PUBLISHABLE_KEY: process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY,
  },
  async headers() {
    const headers = securityHeaders({
      backendUrl: process.env.AMPLIFY_BACKEND_URL,
      s3Bucket: process.env.BUCKET_NAME,
      s3Region: process.env.BUCKET_REGION,
      production: process.env.NODE_ENV === "production",
    });
    return [
      { source: "/:path*", headers },
      // API responses can contain account data or short-lived upload URLs: never cache them.
      { source: "/api/:path*", headers: [{ key: "Cache-Control", value: "no-store" }] },
      { source: "/track/:path*", headers: bearerLinkHeaders },
    ];
  },
};

export default nextConfig;
