import type { Metadata, Viewport } from 'next';
import { Nunito } from 'next/font/google';
import type { ReactNode } from 'react';
import { getAppearance } from '../lib/appearance/server';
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
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Lets the tab bar pad itself for the home indicator on a phone.
  viewportFit: 'cover',
};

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
