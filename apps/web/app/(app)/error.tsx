'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { ErrorContent, logDigest } from '../../components/error-content';
import { barTitleFor } from '../../lib/nav/bar-title';
import { pathSegments } from '../../lib/nav/route-match';

/**
 * A signed-in page that threw while it loaded, such as a failed query. The
 * boundary sits inside the `(app)` layout, so the app bar and the tab bar stay.
 *
 * The page keeps one `h1`. Where the bar holds the page's fixed title as its
 * `h1`, the sentence is a paragraph. Elsewhere, such as a recipe page, the
 * sentence is the `h1`. The bar title comes from the same pure map
 * (`lib/nav/bar-title.ts`).
 *
 * "Try again" calls `retry`, which fetches the page from the server again and
 * draws it. `reset` only draws it again from what the browser already has, so
 * a server error would come straight back.
 */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  const title = barTitleFor(pathSegments(usePathname() ?? '/'));
  useEffect(() => logDigest(error), [error]);
  return <ErrorContent onRetry={retry} heading={!title?.heading} />;
}
