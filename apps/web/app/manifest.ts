import type { MetadataRoute } from 'next';
import { BRAND_COLORS } from '../lib/brand/colors';
import { PWA_ICONS } from '../lib/brand/icons';

// The web app manifest. It lets a phone install Beryl to the Home Screen and
// open it with no browser bars. There is no service worker and no offline
// mode, and no `share_target`: iOS cannot send a share to a Home Screen web
// app, so a share-sheet Shortcut opens /import?url= in Safari instead.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Beryl',
    short_name: 'Beryl',
    description: 'Family meal planner and grocery manager',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: BRAND_COLORS.lightGround,
    theme_color: BRAND_COLORS.lightBand,
    icons: PWA_ICONS.map((icon) => ({
      src: `/pwa-icons/${icon.file}`,
      sizes: `${icon.size}x${icon.size}`,
      type: 'image/png',
      purpose: icon.maskable ? 'maskable' : 'any',
    })),
  };
}
