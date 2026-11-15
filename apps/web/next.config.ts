import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { NextConfig } from 'next';
import { logoSrc } from './lib/brand/logo-file';

// The logo mark shows public/logo.svg, or public/logo.png when there is no SVG.
// Check once, at build time, because a serverless function cannot see the
// public folder.
const logo = logoSrc((file) => existsSync(join(process.cwd(), 'public', file)));

const nextConfig: NextConfig = {
  // @beryl/core ships TypeScript source, so Next must compile it.
  transpilePackages: ['@beryl/core'],
  env: { NEXT_PUBLIC_LOGO_SRC: logo },
};

export default nextConfig;
