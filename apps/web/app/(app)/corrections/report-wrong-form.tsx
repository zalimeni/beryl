'use client';

import Link from 'next/link';
import type { ReportState } from '../../../lib/corrections/fix-reading';
import { recipeFixHref } from '../../../lib/nav/redirects';
import './corrections.css';
import { VOICE } from '../../../lib/voice/phrases';

/**
 * "Report wrong reading" for a line that no flag caught. It sits inside a
 * disclosure, and the button says what it does, so a stray tap cannot report
 * a line. After the report it confirms and links to the fix. The parent owns
 * the state, because the line becomes flagged after the report and the
 * confirmation must stay.
 */
export function ReportWrongForm({
  lineId,
  recipeId,
  state,
  action,
  pending,
}: {
  lineId: string;
  recipeId: string;
  state: ReportState;
  action: (formData: FormData) => void;
  pending: boolean;
}) {
  if (state.status === 'reported') {
    return (
      <p role="status" className="success">
        {VOICE.noted} The line is marked to check.{' '}
        <Link href={recipeFixHref(recipeId)}>Fix it now in the Import tab</Link>
      </p>
    );
  }

  return (
    <details>
      <summary>Report wrong reading</summary>
      <form action={action} className="fix-form">
        <p className="hint">
          Use this when the amount, unit, or ingredient looks wrong and no check was shown. It marks
          the line to check and saves a note for improving the reader.
        </p>
        <input type="hidden" name="line" value={lineId} />
        <button type="submit" className="btn btn-secondary" disabled={pending}>
          {pending ? 'Reporting…' : 'Report this line'}
        </button>
        {state.status === 'error' ? (
          <p role="alert" className="error">
            {state.message}
          </p>
        ) : null}
      </form>
    </details>
  );
}
