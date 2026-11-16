'use client';

import { useEffect } from 'react';
import { AppBar } from '../components/app-bar';
import { ErrorContent, logDigest } from '../components/error-content';
import './tokens.css';
import './globals.css';
import '../components/ui/ui.css';

/**
 * An error in the root layout itself. It replaces the root layout, so it draws
 * its own `<html>` and `<body>`, loads the global styles, and draws the bar
 * with the mark and the name and no title, like the root not-found page. The
 * sentence is the page's one `h1`. The saved theme is in a cookie this page
 * cannot read, so it follows the device.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => logDigest(error), [error]);
  return (
    <html lang="en">
      <body>
        <title>Beryl</title>
        <AppBar showName />
        <ErrorContent onRetry={retry} heading />
      </body>
    </html>
  );
}
