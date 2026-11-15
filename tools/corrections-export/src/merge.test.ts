import { describe, expect, it } from 'vitest';
import { CORRECTIONS_TUNE_SHARE, shareOf } from '@beryl/core/src/ingredients/eval/split';
import { mergeBatch, type Generated } from './merge';
import { cleanRow, type CleanRow } from './rows';
import { raw, reading, type RowSpec } from './testing';

const clean = (...specs: RowSpec[]): CleanRow[] =>
  specs.map((s) => {
    const row = cleanRow(raw(s));
    if ('rejected' in row) throw new Error(row.rejected);
    return row;
  });

const empty = (): Generated => ({ tune: [], blind: [], unlabelled: [] });

/** Invented lines that fall in each share. */
function linesIn(share: 'tune' | 'blind', n: number): string[] {
  const out: string[] = [];
  for (let i = 0; out.length < n; i += 1) {
    const line = `${i + 1} cups test flour`;
    if (shareOf(line, CORRECTIONS_TUNE_SHARE) === share) out.push(line);
  }
  return out;
}
const [tuneLine, tuneLine2] = linesIn('tune', 2) as [string, string];
const [blindLine] = linesIn('blind', 1) as [string];

describe('mergeBatch', () => {
  it('splits by the stable hash, and gives each line a hash id', () => {
    const { generated } = mergeBatch(
      clean({ text: tuneLine }, { text: blindLine }),
      empty(),
      new Set(),
    );
    expect(generated.tune.map((f) => f.raw)).toEqual([tuneLine]);
    expect(generated.blind.map((f) => f.raw)).toEqual([blindLine]);
    expect(generated.tune[0]!.id).toMatch(/^cx-[0-9a-f]{12}$/);
  });

  it('drops a line that is in a hand-labelled set, ignoring case', () => {
    const { generated, stats } = mergeBatch(
      clean({ text: tuneLine.toUpperCase() }),
      empty(),
      new Set([tuneLine]),
    );
    expect(generated.tune).toEqual([]);
    expect(stats.inCuratedSet).toBe(1);
  });

  it('keeps one line for exact and case-only repeats in the batch', () => {
    const { generated, stats } = mergeBatch(
      clean({ text: tuneLine }, { text: tuneLine }, { text: tuneLine.toUpperCase() }),
      empty(),
      new Set(),
    );
    expect(generated.tune).toHaveLength(1);
    expect(stats.repeatedInBatch).toBe(2);
    expect(stats.conflictsInBatch).toBe(0);
  });

  it('keeps the most recent of conflicting corrections, and counts the conflict', () => {
    const { generated, stats } = mergeBatch(
      clean(
        { text: tuneLine, on: '2026-11-12', parsed: reading({ quantity: 3 }) },
        { text: tuneLine, on: '2026-11-10' },
      ),
      empty(),
      new Set(),
    );
    expect(generated.tune[0]!.quantity).toBe(3);
    expect(stats.conflictsInBatch).toBe(1);
  });

  it('on the same day, a fix beats a report, and that is not a conflict', () => {
    const { generated, stats } = mergeBatch(
      clean(
        { text: tuneLine, kind: 'reported_wrong' },
        {
          text: tuneLine,
          kind: 'fixed_reading',
          corrected: { quantity: 1, quantityMax: null, unit: 'cup', note: null },
        },
      ),
      empty(),
      new Set(),
    );
    expect(generated.tune[0]!.shape).toBe('fixed_reading');
    expect(generated.unlabelled).toEqual([]);
    expect(stats.conflictsInBatch).toBe(0);
  });

  it('a later report takes a line out of its scored set', () => {
    const first = mergeBatch(clean({ text: blindLine, on: '2026-11-01' }), empty(), new Set());
    const { generated, stats } = mergeBatch(
      clean({ text: blindLine, kind: 'reported_wrong', on: '2026-11-09' }),
      first.generated,
      new Set(),
    );
    expect(generated.blind).toEqual([]);
    expect(generated.unlabelled.map((l) => l.raw)).toEqual([blindLine]);
    expect(stats.conflictsWithEarlier).toBe(1);
    expect(stats.changes.blind.removed).toBe(1);
  });

  it('a later fix promotes an unlabelled line', () => {
    const first = mergeBatch(clean({ text: tuneLine, kind: 'reported_wrong' }), empty(), new Set());
    const { generated, stats } = mergeBatch(
      clean({
        text: tuneLine,
        kind: 'fixed_reading',
        on: '2026-11-12',
        corrected: { quantity: 1, quantityMax: null, unit: 'cup', note: null },
      }),
      first.generated,
      new Set(),
    );
    expect(generated.unlabelled).toEqual([]);
    expect(generated.tune).toHaveLength(1);
    expect(stats.promoted).toBe(1);
  });

  it('re-reading the overlap day changes nothing and doubles nothing', () => {
    const rows = clean({ text: tuneLine }, { text: blindLine, kind: 'reported_wrong' });
    const first = mergeBatch(rows, empty(), new Set());
    const again = mergeBatch(rows, first.generated, new Set());
    expect(again.generated).toEqual(first.generated);
    expect(again.stats.unchanged).toBe(2);
    expect(again.stats.changes.tune).toEqual({ added: 0, replaced: 0, removed: 0 });
  });

  it('gives the same files whatever order the rows come in', () => {
    const specs: RowSpec[] = linesIn('tune', 6).map((text) => ({ text }));
    const a = mergeBatch(clean(...specs), empty(), new Set());
    const b = mergeBatch(clean(...[...specs].reverse()), empty(), new Set());
    expect(JSON.stringify(b.generated)).toBe(JSON.stringify(a.generated));
  });

  it('lists synonym candidates from the tuning share only', () => {
    const matched = (text: string): RowSpec => ({
      text,
      kind: 'matched_ingredient',
      parsed: reading({ item: 'plain flour' }),
      corrected: { quantity: 2, quantityMax: null, unit: 'cup', note: null, ingredient: 'flour' },
    });
    const { synonyms, synonymsWithheld } = mergeBatch(
      clean(matched(tuneLine), matched(tuneLine2), matched(blindLine), {
        text: '1 egg',
        kind: 'new_ingredient',
        parsed: reading({ quantity: 1, unit: null, item: 'egg' }),
        corrected: { quantity: 1, quantityMax: null, unit: null, ingredient: 'egg' },
      }),
      empty(),
      new Set(),
    );
    expect(synonyms).toEqual([{ item: 'plain flour', ingredient: 'flour', count: 2 }]);
    expect(synonymsWithheld).toBe(1);
  });

  it('counts a row that cannot be a label', () => {
    const { stats } = mergeBatch(
      clean({ text: tuneLine, kind: 'fixed_reading', corrected: { quantity: 1 } }),
      empty(),
      new Set(),
    );
    expect(stats.invalidReading).toBe(1);
  });
});
