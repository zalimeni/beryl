import type { Metadata, Viewport } from 'next';
import { Nunito } from 'next/font/google';
import type { ReactNode } from 'react';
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

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" className={nunito.variable}>
      <body>{children}</body>
    </html>
  );
}
