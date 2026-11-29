'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/**
 * The days that fold up at the top of the week (#445): one row with a title,
 * a short count, and Show. It is a `details`, so it works with a keyboard and
 * a screen reader. The days are in the page either way, so a link to one of
 * them (`#day-2026-11-16`) opens the row and scrolls to the day.
 */
export function EarlierDays({
  title,
  summary,
  children,
}: {
  title: string;
  summary: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    function openForHash() {
      const id = decodeURIComponent(window.location.hash.slice(1));
      const details = ref.current;
      if (!id || !details || details.open) return;
      const target = document.getElementById(id);
      if (target && details.contains(target)) {
        details.open = true;
        // After the browser's own jump to the address, which found the day hidden.
        window.requestAnimationFrame(() => target.scrollIntoView());
      }
    }
    openForHash();
    window.addEventListener('hashchange', openForHash);
    return () => window.removeEventListener('hashchange', openForHash);
  }, []);

  return (
    <details ref={ref} className="plan-earlier">
      <summary className="plan-earlier-summary">
        <span className="plan-earlier-text">
          <span className="plan-earlier-title">{title}</span>
          <span className="plan-earlier-count">{summary}</span>
        </span>
        <span className="plan-earlier-toggle" aria-hidden="true">
          <span className="plan-earlier-show">Show</span>
          <span className="plan-earlier-hide">Hide</span>
        </span>
      </summary>
      {children}
    </details>
  );
}
