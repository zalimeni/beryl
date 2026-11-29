import { CURATED_SETS, FIXTURE_DIR, loadFixtures } from '@beryl/core/src/ingredients/eval/fixtures';
import { normalizeForSplit } from '@beryl/core/src/ingredients/eval/split';
import {
  FILES,
  differs,
  readGenerated,
  readState,
  renderFiles,
  writeFiles,
  type ExportState,
} from './files';
import { feedbackToRows } from './feedback';
import { mergeBatch, type MergeStats } from './merge';
import { renderReport, type ReportInput } from './report';
import { cleanRow, type CleanRow, type Rejection } from './rows';
import type { ExportSource } from './source';

/** Most rows read in one run. The next run goes on from the newest date read. */
export const MAX_ROWS = 5000;

/** Most shared corrections read in one run. The next run goes on from the newest shared day. */
export const MAX_FEEDBACK = 5000;

export interface ExportOptions {
  source: ExportSource;
  /** The fixture folder. Defaults to the one in @beryl/core. */
  dir?: string;
  /** Line keys of the hand-labelled sets. Defaults to every curated set. */
  curatedKeys?: ReadonlySet<string>;
}

export interface ExportResult {
  /** True when files were written. The workflow opens a pull request only then. */
  changed: boolean;
  rowsRead: number;
  stats: MergeStats;
  report: string;
}

export function curatedKeys(): Set<string> {
  return new Set(
    CURATED_SETS.flatMap((s) => loadFixtures(s.name).map((f) => normalizeForSplit(f.raw))),
  );
}

/** The day before a YYYY-MM-DD date: the overlap, so a row made late on that day is not missed. */
export function dayBefore(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export async function runExport(options: ExportOptions): Promise<ExportResult> {
  const dir = options.dir ?? FIXTURE_DIR;
  const state = readState(dir);
  const existing = readGenerated(dir);
  const since = state.newestExported === null ? null : dayBefore(state.newestExported);

  const fetched = await options.source.fetchSince(since, MAX_ROWS + 1);
  const rowCapReached = fetched.length > MAX_ROWS;
  const raw = fetched.slice(0, MAX_ROWS);

  const rejected: Record<Rejection, number> = {
    invalid: 0,
    address: 0,
    phone: 0,
    'too-long': 0,
    empty: 0,
  };
  const rows: CleanRow[] = [];
  for (const row of raw) {
    const clean = cleanRow(row);
    if ('rejected' in clean) rejected[clean.rejected] += 1;
    else rows.push(clean);
  }
  // The date mark for corrections comes from these rows only.
  const newest = rows.reduce<string | null>(
    (max, r) => (max === null || r.createdOn > max ? r.createdOn : max),
    state.newestExported,
  );

  // Shared import fixes. Null from the source means this login cannot read them yet.
  let feedbackReport: ReportInput['feedback'];
  let newestFeedback = state.newestFeedback;
  if (options.source.fetchFeedbackSince !== undefined) {
    const sinceFeedback = state.newestFeedback === null ? null : dayBefore(state.newestFeedback);
    const shared = await options.source.fetchFeedbackSince(sinceFeedback, MAX_FEEDBACK + 1);
    if (shared === null) {
      feedbackReport = null;
    } else {
      const capReached = shared.length > MAX_FEEDBACK;
      const taken = feedbackToRows(shared.slice(0, MAX_FEEDBACK));
      newestFeedback = taken.newestShared ?? newestFeedback;
      // Add-only: a shared fix never replaces a line that is already known, from an
      // earlier export or from this batch's corrections. Its day is the day it was
      // shared, so it cannot say whether it is newer than what is already there.
      const known = new Set<string>([
        ...rows.map((r) => r.key),
        ...[...existing.tune, ...existing.blind, ...existing.unlabelled].map((f) =>
          normalizeForSplit(f.raw),
        ),
      ]);
      let alreadyKnown = 0;
      let kept = 0;
      for (const row of taken.rows) {
        const clean = cleanRow(row);
        if ('rejected' in clean) rejected[clean.rejected] += 1;
        else if (known.has(clean.key)) alreadyKnown += 1;
        else {
          rows.push(clean);
          kept += 1;
        }
      }
      feedbackReport = {
        rows: taken.rows.length,
        kept,
        alreadyKnown,
        malformed: taken.malformed,
        capReached,
      };
    }
  }

  const merged = mergeBatch(rows, existing, options.curatedKeys ?? curatedKeys());
  const nextState: ExportState = {
    newestExported: newest,
    newestFeedback,
    lines: {
      'corrections-tune': merged.generated.tune.length,
      'corrections-blind': merged.generated.blind.length,
      'corrections-unlabelled': merged.generated.unlabelled.length,
    },
    synonymCandidates: merged.synonyms.length,
  };

  const files = renderFiles(merged.generated, merged.synonyms, nextState);
  const report = renderReport({
    since,
    rowsRead: raw.length,
    feedback: feedbackReport,
    rowCapReached,
    rejected,
    rows,
    stats: merged.stats,
    generated: merged.generated,
    synonymPairs: merged.synonyms.length,
    synonymsWithheld: merged.synonymsWithheld,
  });

  // Nothing new: leave every file alone, so the workflow opens nothing.
  const changed = differs(dir, files);
  if (changed) writeFiles(dir, new Map([...files, [FILES.report, report]]));
  return { changed, rowsRead: raw.length, stats: merged.stats, report };
}
