import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // @beryl/core ships TypeScript source, so Next must compile it.
  transpilePackages: ['@beryl/core'],
};

export default nextConfig;
