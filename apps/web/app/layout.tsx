import type { Metadata, Viewport } from 'next';
import { Nunito } from 'next/font/google';
import type { ReactNode } from 'react';
import { getAppearance } from '../lib/appearance/server';
import { themeColorsFor } from '../lib/appearance/theme-color';
import { appleTouchLinks, faviconLinks } from '../lib/brand/icons';
import './tokens.css';
import './globals.css';
import '../components/ui/ui.css';

// Self-hosted at build time, so pages make no request to Google.
const nunito = Nunito({
  subsets: ['latin'],
  weight: ['500', '700', '800', '900'],
  display: 'swap',
  variable: '--font-nunito',
  fallback: ['system-ui', 'sans-serif'],
});

export const metadata: Metadata = {
  title: 'Beryl',
  description: 'Family meal planner and grocery manager',
  // Lets the app open from the iPhone Home Screen with no browser bars.
  appleWebApp: { capable: true, title: 'Beryl', statusBarStyle: 'default' },
  // Built at build time from the logo mark, under /pwa-icons (see docs/install.md).
  icons: { icon: faviconLinks(), apple: appleTouchLinks() },
};

/**
 * The browser bar takes the colour of the header band. It follows the saved
 * theme: a chosen Light or Dark gives that theme's colour, and Follow device
 * gives both, each for the device's own light or dark setting. The theme is
 * in a cookie, so this reads it for each request, as the layout does.
 */
export async function generateViewport(): Promise<Viewport> {
  const { theme } = await getAppearance();
  return {
    width: 'device-width',
    initialScale: 1,
    // Lets the tab bar pad itself for the home indicator on a phone.
    viewportFit: 'cover',
    themeColor: themeColorsFor(theme),
  };
}

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  // The server reads this device's cookies, so the first paint already has
  // the right theme and density. CSS uses both attributes.
  const { theme, density } = await getAppearance();
  return (
    <html lang="en" className={nunito.variable} data-theme={theme} data-density={density}>
      <body>{children}</body>
    </html>
  );
}
