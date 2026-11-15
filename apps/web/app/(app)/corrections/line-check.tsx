'use client';

import { useActionState } from 'react';
import { idleReport, type FixFormValues } from '../../../lib/corrections/fix-reading';
import { reportWrongAction } from './actions';
import { FixReadingForm } from './fix-reading-form';
import { ReportWrongForm } from './report-wrong-form';
import './corrections.css';

interface LineCheckProps {
  lineId: string;
  recipeId: string;
  /** The line as written, for the screen reader label. */
  text: string;
  initial: FixFormValues;
  listId: string;
  /** True when the line is already flagged. Then there is nothing to report. */
  flagged: boolean;
}

/**
 * The quiet per-line control on the recipe page: a small "Check" disclosure.
 * It holds "Fix reading" and, for a line that is not flagged,
 * "Report wrong reading". Nothing else shows on the line.
 */
export function LineCheck({ lineId, recipeId, text, initial, listId, flagged }: LineCheckProps) {
  const [report, reportAction, reportPending] = useActionState(reportWrongAction, idleReport);
  // After a report the line is flagged, but the confirmation must stay.
  const showReport = !flagged || report.status === 'reported';

  return (
    <details className="line-check">
      <summary aria-label={`Check this line: ${text}`}>Check</summary>
      <div className="line-check-body">
        <details>
          <summary>Fix reading</summary>
          <FixReadingForm lineId={lineId} initial={initial} listId={listId} />
        </details>
        {showReport ? (
          <ReportWrongForm
            lineId={lineId}
            recipeId={recipeId}
            state={report}
            action={reportAction}
            pending={reportPending}
          />
        ) : null}
      </div>
    </details>
  );
}
