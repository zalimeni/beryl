import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { NextConfig } from 'next';
import { appVersion } from './lib/brand/version';
import { cookSources, logoSources } from './lib/brand/logo-file';
import { CLIENT_CACHE_SECONDS } from './lib/nav/cache';
import { buildSecurityHeaders, buildShareHeaders } from './lib/security/headers';

// The logo images are public/logo.* (the full badge) and public/logo-mark.*
// (the small mark), public/logo-bust.* (the head and shoulders), and
// public/logo-icon.* (the Home Screen icon source), SVG or PNG. Check once, at build time, because a
// serverless function cannot see the public folder. The install icons are
// built at build time too (see app/pwa-icons).
const inPublic = (file: string) => existsSync(join(process.cwd(), 'public', file));
const logo = logoSources(inPublic);
// The cook's pose pictures, public/cook-<pose>.*, as a JSON object of pose to address.
const cook = cookSources(inPublic);

// The version shown on the About page: the short commit hash Vercel gives the
// build. It is empty for a local build, and the page then shows no version.
const version = appVersion(process.env.VERCEL_GIT_COMMIT_SHA);

const nextConfig: NextConfig = {
  // @beryl/core ships TypeScript source, so Next must compile it.
  transpilePackages: ['@beryl/core'],
  // Stop `next dev` writing a generated AGENTS.md into this folder.
  agentRules: false,
  // A visited page is drawn again from the client cache, so going back to a tab
  // shows no loading frame. See docs/navigation.md (#533).
  experimental: { staleTimes: { dynamic: CLIENT_CACHE_SECONDS } },
  env: {
    NEXT_PUBLIC_LOGO_SRC: logo.logo,
    NEXT_PUBLIC_LOGO_MARK_SRC: logo.mark,
    NEXT_PUBLIC_LOGO_BUST_SRC: logo.bust,
    NEXT_PUBLIC_COOK_SRCS: JSON.stringify(cook),
    NEXT_PUBLIC_APP_VERSION: version,
    NEXT_PUBLIC_LOGO_ICON_SRC: logo.icon,
  },
  // The To fix list was a section of Import. Links to it carried `?recipe=` (pin
  // one recipe) or `?limit=` (show more), and go to the To fix tab of Recipes.
  // The rest of the query goes along. A fragment cannot be seen by the
  // server, so no link in the app uses the old address with one.
  async redirects() {
    return ['recipe', 'limit'].map((key) => ({
      source: '/import',
      has: [{ type: 'query' as const, key }],
      destination: '/recipes/to-fix',
      permanent: false,
    }));
  },
  // Security headers on every route. See docs/security.md.
  async headers() {
    const headers = buildSecurityHeaders({
      supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
      dev: process.env.NODE_ENV !== 'production',
    });
    return [
      { source: '/:path*', headers },
      // Later rules win for the same header name. See docs/sharing.md.
      { source: '/s/:token', headers: buildShareHeaders() },
    ];
  },
};

export default nextConfig;
