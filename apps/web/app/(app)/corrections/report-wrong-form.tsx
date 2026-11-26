'use client';

import type { ReportState } from '../../../lib/corrections/fix-reading';
import './corrections.css';
import { VOICE } from '../../../lib/voice/phrases';

/**
 * "Report wrong reading" for a line that no flag caught. It sits inside a
 * disclosure, and the button says what it does, so a stray tap cannot report
 * a line. After the report it confirms and offers the Fix line sheet. The parent owns
 * the state, because the line becomes flagged after the report and the
 * confirmation must stay.
 */
export function ReportWrongForm({
  lineId,
  state,
  action,
  pending,
  onFix,
}: {
  lineId: string;
  state: ReportState;
  action: (formData: FormData) => void;
  pending: boolean;
  /** Open the Fix line sheet for this line, in place. */
  onFix: () => void;
}) {
  if (state.status === 'reported') {
    return (
      <p role="status" className="success">
        {VOICE.noted} The line is marked to check.{' '}
        <button type="button" className="btn-link" onClick={onFix}>
          Fix it now
        </button>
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
