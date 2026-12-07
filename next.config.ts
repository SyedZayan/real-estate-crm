import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  async rewrites() {
    return {
      beforeFiles: [{
        source: '/login',
        destination: '/agency-login',
        missing: process.env.NESTCRM_ENABLE_LEGACY_LOGIN === '1'
          ? [{ type: 'query', key: 'legacy', value: '1' }]
          : [],
      }],
      afterFiles: [],
      fallback: [],
    };
  },
};

export default nextConfig;
