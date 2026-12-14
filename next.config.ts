import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Amplify injects these at build time; both are safe for browser code (RLS enforces access).
  env: {
    AMPLIFY_BACKEND_URL: process.env.AMPLIFY_BACKEND_URL,
    AMPLIFY_BACKEND_PUBLISHABLE_KEY: process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY,
  },
};

export default nextConfig;
