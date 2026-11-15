import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { NextConfig } from 'next';

// The logo slot shows public/logo.svg when the file exists. Check once, at
// build time, because a serverless function cannot see the public folder.
const logoSrc = existsSync(join(process.cwd(), 'public', 'logo.svg')) ? '/logo.svg' : '';

const nextConfig: NextConfig = {
  // @beryl/core ships TypeScript source, so Next must compile it.
  transpilePackages: ['@beryl/core'],
  env: { NEXT_PUBLIC_LOGO_SRC: logoSrc },
};

export default nextConfig;
