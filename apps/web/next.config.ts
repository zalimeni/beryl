import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { NextConfig } from 'next';
import { logoSources } from './lib/brand/logo-file';
import { buildSecurityHeaders } from './lib/security/headers';

// The logo images are public/logo.* (the full badge) and public/logo-mark.*
// (the small mark), and public/logo-bust.* (the head and shoulders), SVG or PNG. Check once, at build time, because a
// serverless function cannot see the public folder. The install icons are
// built from the mark at build time too (see app/pwa-icons).
const logo = logoSources((file) => existsSync(join(process.cwd(), 'public', file)));

const nextConfig: NextConfig = {
  // @beryl/core ships TypeScript source, so Next must compile it.
  transpilePackages: ['@beryl/core'],
  env: {
    NEXT_PUBLIC_LOGO_SRC: logo.logo,
    NEXT_PUBLIC_LOGO_MARK_SRC: logo.mark,
    NEXT_PUBLIC_LOGO_BUST_SRC: logo.bust,
  },
  // Security headers on every route. See docs/security.md.
  async headers() {
    const headers = buildSecurityHeaders({
      supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
      dev: process.env.NODE_ENV !== 'production',
    });
    return [{ source: '/:path*', headers }];
  },
};

export default nextConfig;
