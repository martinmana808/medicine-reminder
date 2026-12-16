import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // React <ViewTransition>: tab switches and list changes animate.
    viewTransition: true,
  },
};

export default nextConfig;
