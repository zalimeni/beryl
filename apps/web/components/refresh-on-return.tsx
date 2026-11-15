'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { shouldRefresh } from '../lib/nav/refresh';

/**
 * Asks the server for fresh data when the person comes back to the app, for
 * example to the installed Home Screen app after adding a recipe in Safari.
 * It listens for the page becoming visible again and for a page restored from
 * the back-forward cache. It refreshes at most once every 30 seconds, and
 * never on a page with an editor or settings form. It draws nothing. There is
 * no polling and no realtime connection.
 */
export function RefreshOnReturn() {
  const router = useRouter();
  const pathname = usePathname();
  // Kept in refs, so the listeners are added once and always read the latest.
  const pathRef = useRef(pathname);
  const lastRef = useRef<number | null>(null);

  useEffect(() => {
    pathRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    // The page was just loaded, so its data is fresh.
    lastRef.current = Date.now();

    function refreshIfDue() {
      const now = Date.now();
      if (!shouldRefresh({ pathname: pathRef.current, now, lastRefreshAt: lastRef.current })) {
        return;
      }
      lastRef.current = now;
      router.refresh();
    }
    function onVisibility() {
      if (document.visibilityState === 'visible') refreshIfDue();
    }
    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) refreshIfDue();
    }

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [router]);

  return null;
}
