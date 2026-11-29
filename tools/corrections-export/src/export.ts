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
import { renderReport } from './report';
import { cleanRow, type CleanRow, type Rejection } from './rows';
import type { ExportSource } from './source';

/** Most rows read in one run. The next run goes on from the newest date read. */
export const MAX_ROWS = 5000;

/** Most feedback rows read in one run. Each holds up to 500 corrections. */
export const MAX_FEEDBACK = 200;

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

  // Shared import fixes. Null from the source means this login cannot read them yet.
  const feedback = (await options.source.fetchFeedbackSince?.(since, MAX_FEEDBACK)) ?? null;
  const fromFeedback = feedback === null ? null : feedbackToRows(feedback);
  const extra = fromFeedback?.rows.slice(0, MAX_ROWS) ?? [];

  const rejected: Record<Rejection, number> = {
    invalid: 0,
    address: 0,
    phone: 0,
    'too-long': 0,
    empty: 0,
  };
  const rows: CleanRow[] = [];
  for (const row of [...raw, ...extra]) {
    const clean = cleanRow(row);
    if ('rejected' in clean) rejected[clean.rejected] += 1;
    else rows.push(clean);
  }

  const merged = mergeBatch(rows, existing, options.curatedKeys ?? curatedKeys());
  const newest = rows.reduce<string | null>(
    (max, r) => (max === null || r.createdOn > max ? r.createdOn : max),
    state.newestExported,
  );
  const nextState: ExportState = {
    newestExported: newest,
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
    feedback:
      fromFeedback === null ? null : { rows: extra.length, malformed: fromFeedback.malformed },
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
  return { changed, rowsRead: raw.length + extra.length, stats: merged.stats, report };
}
