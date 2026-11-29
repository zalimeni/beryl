'use client';

import { useActionState } from 'react';
import { ShareFixesHost } from '../../../components/share-fixes';
import { idleReport, type FixFormValues } from '../../../lib/corrections/fix-reading';
import { reportWrongAction } from './actions';
import type { FixFocus } from '../../../lib/nav/redirects';
import { LineFixSheet, useLinkedSheet } from './line-fixer';
import { ReportWrongForm } from './report-wrong-form';
import './corrections.css';

interface LineCheckProps {
  lineId: string;
  /** The line as written, for the screen reader label. */
  text: string;
  initial: FixFormValues;
  /** True when the line is already flagged. Then there is nothing to report. */
  flagged: boolean;
  /** Open the Fix line sheet on load, for a link to this line (`?fix=`). */
  autoOpen?: boolean;
  focus?: FixFocus | null;
  /** The recipe to show the "Source data" link for in the sheet, or null when it has no source. */
  sourceRecipeId?: string | null;
}

/**
 * The quiet per-line control on the recipe page: a small "Check" disclosure.
 * It holds "Fix line" and, for a line that is not flagged, "Report wrong
 * reading". Nothing else shows on the line. The sheet sits outside the
 * disclosure, so a link can open it while the disclosure is closed.
 */
export function LineCheck({
  lineId,
  text,
  initial,
  flagged,
  autoOpen = false,
  focus = null,
  sourceRecipeId = null,
}: LineCheckProps) {
  const sheet = useLinkedSheet(autoOpen);
  const [report, reportAction, reportPending] = useActionState(reportWrongAction, idleReport);
  // After a report the line is flagged, but the confirmation must stay.
  const showReport = !flagged || report.status === 'reported';

  return (
    <ShareFixesHost>
      <details className="line-check">
        <summary aria-label={`Check this line: ${text}`}>Check</summary>
        <div className="line-check-body">
          <button type="button" className="btn btn-secondary" onClick={() => sheet.setOpen(true)}>
            Fix line
          </button>
          {showReport ? (
            <ReportWrongForm
              lineId={lineId}
              state={report}
              action={reportAction}
              pending={reportPending}
              onFix={() => sheet.setOpen(true)}
            />
          ) : null}
        </div>
      </details>
      <LineFixSheet
        lineId={lineId}
        text={text}
        fixValues={initial}
        open={sheet.open}
        onClose={sheet.close}
        focus={focus}
        sourceRecipeId={sourceRecipeId}
      />
    </ShareFixesHost>
  );
}
