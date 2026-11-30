import { failureClasses, renderBlindSummary } from '@beryl/core/src/ingredients/eval/blind';
import {
  accuracy,
  evaluateFixtures,
  flagStats,
  type LineOutcome,
} from '@beryl/core/src/ingredients/eval/evaluate';
import { MIN_LINES_FOR_FLOOR, type Fixture } from '@beryl/core/src/ingredients/eval/fixtures';
import { formatTable } from '@beryl/core/src/ingredients/eval/report';
import type { Generated, MergeStats, SetName } from './merge';
import { KINDS, type CleanRow, type Rejection } from './rows';

/*
 * The pull request body. It holds counts only: no line, no reading, and no
 * text from a row. Every label in it comes from a closed list (kinds, flag
 * reasons, failure classes, set names) or was checked against a pattern
 * (parser versions, dates). So it cannot show a blind line, and row text
 * cannot inject markdown or mention anyone.
 */

export interface ReportInput {
  since: string | null;
  rowsRead: number;
  rowCapReached: boolean;
  /** Shared import fixes: rows taken and entries skipped, or null when this login cannot read them. */
  feedback?: {
    rows: number;
    kept: number;
    alreadyKnown: number;
    malformed: number;
    capReached: boolean;
  } | null;
  rejected: Record<Rejection, number>;
  rows: readonly CleanRow[];
  stats: MergeStats;
  generated: Generated;
  synonymPairs: number;
  synonymsWithheld: number;
}

const pct = (part: number, whole: number): string =>
  whole === 0 ? 'n/a' : `${((100 * part) / whole).toFixed(1)}%`;

function counts(values: readonly string[]): [string, number][] {
  const map = new Map<string, number>();
  for (const v of values) map.set(v, (map.get(v) ?? 0) + 1);
  return [...map].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

const table = (headers: string[], rows: [string, number][]): string =>
  rows.length === 0
    ? '_None._'
    : formatTable(
        headers,
        rows.map(([k, n]) => [k, String(n)]),
      );

/** How the current parser reads one set. Counts only. */
function evalSection(name: string, fixtures: readonly Fixture[], blind: boolean): string {
  const outcomes = evaluateFixtures(fixtures);
  const a = accuracy(outcomes);
  const f = flagStats(outcomes);
  const wrong = outcomes.filter((o: LineOutcome) => !o.result.line);
  const out = [
    `#### ${name}${blind ? ' (blind, counts only)' : ''}`,
    '',
    `${a.total} lines. The current parser reads ${f.wrong} wrongly (${pct(f.wrong, a.total)}). ` +
      `${f.caught} of them are flagged and ${f.slipped} slip through.`,
    '',
    'Wrong lines by failure class (a line can count in more than one):',
    '',
    table(['Class', 'Lines'], counts(wrong.flatMap(failureClasses))),
    '',
    'Wrong lines by the current flag reason:',
    '',
    table(
      ['Reason', 'Lines'],
      counts(wrong.flatMap((o) => (o.reasons.length ? o.reasons : ['none (slipped)']))),
    ),
  ];
  if (blind && outcomes.length > 0) {
    out.push(
      '',
      '<details><summary>Blind summary</summary>',
      '',
      renderBlindSummary({ set: { name, blind: true }, outcomes, uncertain: [] }),
      '',
      '</details>',
    );
  }
  if (!blind && a.total >= MIN_LINES_FOR_FLOOR) {
    out.push(
      '',
      `${name} has at least ${MIN_LINES_FOR_FLOOR} lines. A regression floor may now be added in accuracy.test.ts.`,
    );
  }
  return out.join('\n');
}

function evalSections(generated: Generated): string {
  try {
    return [
      evalSection('corrections-tune', generated.tune, false),
      '',
      evalSection('corrections-blind', generated.blind, true),
    ].join('\n');
  } catch (error) {
    // The report never fails the run. Say only what kind of error it was.
    const kind = error instanceof Error ? error.name : 'unknown error';
    return `The eval could not run (${kind}). Run \`pnpm --filter @beryl/core test\` to see why.`;
  }
}

const SET_FILES: Record<SetName, string> = {
  tune: 'corrections-tune',
  blind: 'corrections-blind',
  unlabelled: 'corrections-unlabelled',
};

function feedbackNote(feedback: ReportInput['feedback']): string[] {
  if (feedback === undefined) return [];
  return [
    feedback === null
      ? 'Shared import fixes: not readable by this login (the view `fixture_export_api.fixture_export_import_fixes` is not there yet). Skipped.'
      : `Shared import fixes: ${feedback.rows} corrections read, ${feedback.kept} new lines after the checks, ${feedback.alreadyKnown} already known (shared fixes never replace a known line), ${feedback.malformed} skipped for a bad shared day.` +
        (feedback.capReached ? ' The cap was reached. The next run reads the rest.' : ''),
    '',
  ];
}

export function renderReport(input: ReportInput): string {
  const { stats, generated } = input;
  const kinds = KINDS.map((k): [string, number] => [
    k,
    input.rows.filter((r) => r.kind === k).length,
  ]);
  const dropped: [string, number][] = [
    ...(Object.entries(input.rejected) as [string, number][]),
    ['invalid reading', stats.invalidReading] as [string, number],
  ].filter(([, n]) => n > 0);

  return [
    '## Corrections export',
    '',
    `Rows read: ${input.rowsRead}, from ${input.since ?? 'the start'} onward (one day of overlap with the last export).` +
      (input.rowCapReached ? ' The row cap was reached. The next run reads the rest.' : ''),
    '',
    ...feedbackNote(input.feedback),
    '### Rows by kind',
    '',
    table(['Kind', 'Rows'], kinds),
    '',
    'Rows dropped by the hygiene checks:',
    '',
    table(['Reason', 'Rows'], dropped),
    '',
    'Rows by parser version:',
    '',
    table(['Version', 'Rows'], counts(input.rows.map((r) => r.parserVersion))),
    '',
    'Flag reasons the lines had when they were corrected:',
    '',
    table(['Reason', 'Rows'], counts(input.rows.flatMap((r) => r.flagReasons))),
    '',
    '### New lines per set',
    '',
    formatTable(
      ['Set', 'Added', 'Replaced', 'Removed', 'Lines now'],
      (['tune', 'blind', 'unlabelled'] as const).map((set) => [
        SET_FILES[set],
        String(stats.changes[set].added),
        String(stats.changes[set].replaced),
        String(stats.changes[set].removed),
        String(generated[set].length),
      ]),
    ),
    '',
    '### Duplicates and conflicts',
    '',
    `- Already in a hand-labelled set (rows dropped): ${stats.inCuratedSet}`,
    `- Repeated in this batch, exact or case-only (extra rows dropped): ${stats.repeatedInBatch}`,
    `- Exported before and unchanged: ${stats.unchanged}`,
    `- Lines whose rows in this batch disagree (most recent kept): ${stats.conflictsInBatch}`,
    `- Lines that differ from an earlier export (replaced): ${stats.conflictsWithEarlier}`,
    `- Lines moved from unlabelled to a scored set: ${stats.promoted}`,
    '',
    '### Synonym candidates',
    '',
    `${input.synonymPairs} pairs in \`corrections-synonyms.json\`, from the tuning share only. ` +
      `${input.synonymsWithheld} blind lines would add more; they are not listed. Nothing is added to a seed list.`,
    '',
    '### How the current parser reads the new sets',
    '',
    evalSections(generated),
    '',
  ].join('\n');
}
