'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { scrollKey, scrollTarget } from '../lib/nav/scroll';

/** How long to wait for a page to grow tall enough. */
const RESTORE_WAIT_MS = 1000;

/**
 * Brings a tab page back at the scroll position it was left at (#533). The
 * position is noted when a link is pressed, while the old page still shows.
 * Back and forward are left to the browser. It draws nothing, and the
 * positions go when the app is closed.
 */
export function KeepScroll() {
  const pathname = usePathname();
  const positions = useRef(new Map<string, number>());
  const traversal = useRef(false);

  useEffect(() => {
    function note(event: MouseEvent) {
      traversal.current = false;
      if (!(event.target instanceof Element) || event.target.closest('a[href]') === null) return;
      const { pathname: path, search } = window.location;
      const key = scrollKey(path, search);
      // A page that is still loading has nothing to keep.
      if (key === null || document.querySelector('main[aria-busy="true"]')) return;
      positions.current.set(key, window.scrollY);
    }
    function onPopState() {
      traversal.current = true;
    }
    document.addEventListener('click', note, true);
    window.addEventListener('popstate', onPopState);
    return () => {
      document.removeEventListener('click', note, true);
      window.removeEventListener('popstate', onPopState);
    };
  }, []);

  // Runs after Next has scrolled the new page to the top. The content can be
  // drawn a few frames later, so it waits until the page is tall enough. A
  // touch or a wheel turn means the person has taken over.
  useEffect(() => {
    if (traversal.current) return;
    const target = scrollTarget(positions.current, window.location);
    if (target === null) return;
    const top: number = target;
    const deadline = performance.now() + RESTORE_WAIT_MS;
    let frame = 0;
    function restore() {
      const room = document.documentElement.scrollHeight - window.innerHeight;
      if (room < top && performance.now() < deadline) {
        frame = requestAnimationFrame(restore);
        return;
      }
      stop();
      window.scrollTo({ top, behavior: 'instant' });
    }
    function stop() {
      cancelAnimationFrame(frame);
      window.removeEventListener('touchstart', stop);
      window.removeEventListener('wheel', stop);
    }
    window.addEventListener('touchstart', stop, { passive: true });
    window.addEventListener('wheel', stop, { passive: true });
    restore();
    return stop;
  }, [pathname]);

  return null;
}
