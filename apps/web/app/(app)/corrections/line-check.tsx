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
  /** Why a flagged line is flagged, in one short line. Null for a line with no flag. */
  reason?: string | null;
  /** The sheet field a flagged line's Fix puts the cursor in, when it needs one. */
  fixFocus?: FixFocus | null;
  /** Open the Fix line sheet on load, for a link to this line (`?fix=`). */
  autoOpen?: boolean;
  focus?: FixFocus | null;
  /** The recipe to show the "Source data" link for in the sheet, or null when it has no source. */
  sourceRecipeId?: string | null;
}

/** A square with a pencil: the "edit" icon. A stroke icon, like the tab bar's. */
function EditIcon() {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M11 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5" />
      <path d="M18.4 2.6a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4z" />
    </svg>
  );
}

/**
 * The per-line control on the recipe page. A line with no flag shows a small
 * edit icon at its end. It opens a panel with "Fix line" and "Report wrong
 * reading", and nothing else shows on the line, so a clean recipe shows no
 * warning. A flagged line shows its reason and a "Fix" button that opens the
 * Fix line sheet in place; the page tints the row. The sheet sits outside the
 * disclosure, so a link can open it while the disclosure is closed.
 */
export function LineCheck({
  lineId,
  text,
  initial,
  flagged,
  reason = null,
  fixFocus = null,
  autoOpen = false,
  focus = null,
  sourceRecipeId = null,
}: LineCheckProps) {
  const sheet = useLinkedSheet(autoOpen);
  const [report, reportAction, reportPending] = useActionState(reportWrongAction, idleReport);
  // After a report the line is flagged, but the confirmation must stay.
  const reported = report.status === 'reported';
  const showReport = !flagged || reported;
  const warn = flagged && !reported;

  return (
    <ShareFixesHost>
      {warn ? (
        <div className="line-flag">
          <span className="line-flag-reason">{reason ?? 'This line needs a check.'}</span>
          <button
            type="button"
            className="btn-link line-flag-fix"
            aria-label={`Fix line: ${text}`}
            onClick={() => sheet.setOpen(true)}
          >
            Fix
          </button>
        </div>
      ) : (
        <details className="line-check">
          <summary aria-label={`Edit ${text}`}>
            <EditIcon />
          </summary>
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
      )}
      <LineFixSheet
        lineId={lineId}
        text={text}
        fixValues={initial}
        open={sheet.open}
        onClose={sheet.close}
        focus={focus ?? fixFocus}
        sourceRecipeId={sourceRecipeId}
      />
    </ShareFixesHost>
  );
}
