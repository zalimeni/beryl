'use client';

import { useRef, type KeyboardEvent, type ReactNode } from 'react';

/**
 * The ⋯ button on a meal card, and the actions behind it. A `details`, so
 * the button opens with Enter or Space and a screen reader hears it as
 * expandable. Escape closes it and puts focus back on the button.
 */
export function MealMenu({ title, children }: { title: string; children: ReactNode }) {
  const details = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !details.current?.open) return;
    details.current.open = false;
    summary.current?.focus();
  }
  return (
    <details ref={details} className="plan-menu" onKeyDown={onKeyDown}>
      <summary ref={summary} className="plan-menu-button" aria-label={`More for ${title}`}>
        <span aria-hidden="true">⋯</span>
      </summary>
      <div className="plan-menu-body">{children}</div>
    </details>
  );
}
