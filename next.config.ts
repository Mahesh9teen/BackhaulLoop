import type { NextConfig } from "next";
import { bearerLinkHeaders, securityHeaders } from "./lib/securityHeaders";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Amplify injects these at build time; both are safe for browser code (RLS enforces access).
  env: {
    AMPLIFY_BACKEND_URL: process.env.AMPLIFY_BACKEND_URL,
    AMPLIFY_BACKEND_PUBLISHABLE_KEY: process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY,
    // Public by design: the browser needs it to create a push subscription. The private key lives only in the dispatcher Lambda.
    VAPID_PUBLIC_KEY: process.env.VAPID_PUBLIC_KEY,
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
      // The service worker must always be re-checked so a fixed worker reaches users promptly.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }, { key: "Content-Type", value: "text/javascript; charset=utf-8" }] },
    ];
  },
};

export default nextConfig;
