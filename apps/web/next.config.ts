import type { NextConfig } from 'next';
const config: NextConfig = {
  transpilePackages: ['@businessos/core'],
  devIndicators: false,
  poweredByHeader: false,
};
export default config;
