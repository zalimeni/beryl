import type { RawRow } from './rows';

/*
 * Shared import fixes. "Share these fixes" in the app stores a feedback row
 * whose payload holds the recipe's parse corrections. The export reads them
 * through the view `fixture_export_api.fixture_export_import_fixes`: one row
 * per correction, with the same columns as the export view of corrections,
 * the day the correction was made, and the day it was shared (no id, sender,
 * recipe, or note). Rows of dismissed feedback, feedback with no recipe, and
 * recipes that stay out of shared test data never appear. The payload is
 * untrusted: this file only checks the day it was shared, and `cleanRow`
 * checks every other field.
 */

/** One row of the view. Every column is read as text. */
export interface FeedbackRow {
  original_text: unknown;
  parsed: unknown;
  corrected: unknown;
  kind: unknown;
  parser_version: unknown;
  flag_reasons: unknown;
  /** The day of the correction itself. Checked by `cleanRow`. */
  created_on: unknown;
  /** The day the fixes were shared. The export's cursor. */
  shared_on: unknown;
}

export interface FeedbackRows {
  rows: RawRow[];
  /** Rows with no valid shared day. They are skipped. */
  malformed: number;
  /** The newest valid shared day, or null. */
  newestShared: string | null;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Turn view rows into rows for `cleanRow`. A row with a bad shared day is counted and skipped. */
export function feedbackToRows(feedback: readonly FeedbackRow[]): FeedbackRows {
  const rows: RawRow[] = [];
  let malformed = 0;
  let newestShared: string | null = null;
  for (const item of feedback) {
    if (typeof item.shared_on !== 'string' || !DAY.test(item.shared_on)) {
      malformed += 1;
      continue;
    }
    if (newestShared === null || item.shared_on > newestShared) newestShared = item.shared_on;
    rows.push({
      original_text: item.original_text,
      parsed: item.parsed,
      corrected: item.corrected,
      kind: item.kind,
      parser_version: item.parser_version,
      flag_reasons: item.flag_reasons,
      created_on: item.created_on,
    });
  }
  return { rows, malformed, newestShared };
}
