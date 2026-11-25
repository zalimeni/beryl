import type { ReactNode } from 'react';

/**
 * A small "i" button that opens a short explanation under it. It is a
 * native `details`, so it works without JavaScript and keeps the page's
 * focus ring and tap size. `label` names the button for a screen reader.
 * The styles are in `app/(app)/plan/plan.css`.
 */
export function InfoHelp({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="info-help">
      <summary aria-label={label}>
        <span aria-hidden="true">i</span>
      </summary>
      <div className="info-help-body">{children}</div>
    </details>
  );
}
