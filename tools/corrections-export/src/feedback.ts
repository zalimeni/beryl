import type { RawRow } from './rows';

/*
 * Shared import fixes. "Share these fixes" in the app stores a feedback row
 * whose payload holds the recipe's parse corrections: the same columns as
 * parse_corrections. The export reads them through the view
 * `fixture_export_import_fixes` (the `corrections` array and the UTC day, and
 * nothing else of the row). The payload is untrusted: this file only reshapes
 * each correction into the row form that `cleanRow` checks, and counts what
 * it cannot reshape. It never looks at a field's content.
 */

/** One row of public.fixture_export_import_fixes. `corrections` is JSON text. */
export interface FeedbackRow {
  corrections: unknown;
  day: unknown;
}

/** Most corrections taken from one feedback row. The app sends at most 500. */
export const MAX_PER_FEEDBACK = 500;

export interface FeedbackRows {
  rows: RawRow[];
  /** Feedback rows or corrections that were not the expected shape. */
  malformed: number;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

const json = (value: unknown): string | null =>
  value === null || value === undefined ? null : JSON.stringify(value);

/** Turn feedback rows into rows for `cleanRow`. A bad row is counted and skipped. */
export function feedbackToRows(feedback: readonly FeedbackRow[]): FeedbackRows {
  const rows: RawRow[] = [];
  let malformed = 0;
  for (const item of feedback) {
    let list: unknown;
    try {
      list = typeof item.corrections === 'string' ? JSON.parse(item.corrections) : null;
    } catch {
      list = null;
    }
    if (!Array.isArray(list) || typeof item.day !== 'string' || !DAY.test(item.day)) {
      malformed += 1;
      continue;
    }
    for (const entry of list.slice(0, MAX_PER_FEEDBACK) as unknown[]) {
      if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
        malformed += 1;
        continue;
      }
      const c = entry as Record<string, unknown>;
      rows.push({
        original_text: c.original_text,
        parsed: json(c.parsed),
        corrected: json(c.corrected),
        kind: c.kind,
        parser_version: c.parser_version,
        flag_reasons: json(c.flag_reasons),
        created_on: item.day,
      });
    }
  }
  return { rows, malformed };
}
