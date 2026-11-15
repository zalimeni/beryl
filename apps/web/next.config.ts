import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { NextConfig } from 'next';
import { logoSources } from './lib/brand/logo-file';

// The logo images are public/logo.* (the full badge) and public/logo-mark.*
// (the small mark), SVG or PNG. Check once, at build time, because a
// serverless function cannot see the public folder. The install icons are
// built from the mark at build time too (see app/pwa-icons).
const logo = logoSources((file) => existsSync(join(process.cwd(), 'public', file)));

const nextConfig: NextConfig = {
  // @beryl/core ships TypeScript source, so Next must compile it.
  transpilePackages: ['@beryl/core'],
  env: { NEXT_PUBLIC_LOGO_SRC: logo.logo, NEXT_PUBLIC_LOGO_MARK_SRC: logo.mark },
};

export default nextConfig;
