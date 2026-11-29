import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CORRECTIONS_TUNE_SHARE, shareOf } from '@beryl/core/src/ingredients/eval/split';
import { dayBefore, MAX_ROWS, runExport } from './export';
import { FILES, sha256 } from './files';
import type { FeedbackRow } from './feedback';
import type { RawRow } from './rows';
import type { ExportSource } from './source';
import { raw, reading } from './testing';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'corrections-export-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** A source that returns the rows on or after `since`, and records each call. */
function stub(rows: RawRow[]): ExportSource & { calls: (string | null)[] } {
  const calls: (string | null)[] = [];
  return {
    calls,
    fetchSince: vi.fn(async (since: string | null, limit: number) => {
      calls.push(since);
      return rows
        .filter((r) => since === null || (r.created_on as string) >= since)
        .slice(0, limit);
    }),
  };
}

const read = (name: string): string => readFileSync(join(dir, name), 'utf8');
const json = <T>(name: string): T => JSON.parse(read(name)) as T;

function lines(share: 'tune' | 'blind', n: number): string[] {
  const out: string[] = [];
  for (let i = 0; out.length < n; i += 1) {
    const line = `${i + 1} tbsp invented sauce`;
    if (shareOf(line, CORRECTIONS_TUNE_SHARE) === share) out.push(line);
  }
  return out;
}

// One row of every kind, plus rows the hygiene checks drop.
const blindLines = lines('blind', 3);
const tuneLines = lines('tune', 4);
const everyKind: RawRow[] = [
  raw({ text: tuneLines[0]!, parsed: reading({ unit: 'tbsp', item: 'invented sauce' }) }),
  raw({
    text: tuneLines[1]!,
    kind: 'fixed_reading',
    corrected: { quantity: 4, quantityMax: null, unit: 'tbsp', note: null },
  }),
  raw({
    text: tuneLines[2]!,
    kind: 'matched_ingredient',
    parsed: reading({ unit: 'tbsp', item: 'invented sauce' }),
    corrected: { quantity: 2, quantityMax: null, unit: 'tbsp', note: null, ingredient: 'sauce' },
  }),
  raw({
    text: tuneLines[3]!,
    kind: 'new_ingredient',
    parsed: reading({ unit: 'tbsp', item: 'invented sauce' }),
    corrected: { quantity: 2, quantityMax: null, unit: 'tbsp', note: null, ingredient: 'sauce' },
  }),
  raw({ text: blindLines[0]!, parsed: reading({ unit: 'tbsp', item: 'invented sauce' }) }),
  raw({ text: blindLines[1]!, kind: 'reported_wrong', on: '2026-11-11' }),
  raw({ text: blindLines[2]!, kind: 'line_edited' }),
  raw({ text: '1 cup sauce from www.example.com' }),
  raw({ text: '2 cups milk' }),
];

describe('runExport', () => {
  it('writes every file, with a matching blind hash and state', async () => {
    const source = stub(everyKind);
    const result = await runExport({ source, dir, curatedKeys: new Set(['2 cups milk']) });

    expect(result.changed).toBe(true);
    expect(source.calls).toEqual([null]);
    const tune = json<{ shape: string }[]>(FILES.tune);
    const blind = json<{ raw: string }[]>(FILES.blind);
    expect(tune.map((f) => f.shape).sort()).toEqual([
      'confirmed_right',
      'fixed_reading',
      'matched_ingredient',
      'new_ingredient',
    ]);
    expect(blind.map((f) => f.raw)).toEqual([blindLines[0]]);
    expect(json<unknown[]>(FILES.unlabelled)).toHaveLength(2);
    expect(json<unknown[]>(FILES.synonyms)).toEqual([
      { item: 'invented sauce', ingredient: 'sauce', count: 2 },
    ]);
    expect(json(FILES.hashes)).toEqual({ 'corrections-blind': sha256(read(FILES.blind)) });
    expect(json(FILES.state)).toEqual({
      newestExported: '2026-11-11',
      lines: { 'corrections-tune': 4, 'corrections-blind': 1, 'corrections-unlabelled': 2 },
      synonymCandidates: 1,
    });
    expect(result.stats.inCuratedSet).toBe(1);
  });

  it('reads from the day before the newest export, and a second run changes nothing', async () => {
    const source = stub(everyKind);
    await runExport({ source, dir, curatedKeys: new Set() });
    const before = [FILES.tune, FILES.blind, FILES.state, FILES.report].map(read);
    const second = await runExport({ source, dir, curatedKeys: new Set() });
    expect(source.calls).toEqual([null, '2026-11-10']);
    expect(second.changed).toBe(false);
    expect([FILES.tune, FILES.blind, FILES.state, FILES.report].map(read)).toEqual(before);
  });

  it('writes nothing when there are no rows', async () => {
    const result = await runExport({ source: stub([]), dir, curatedKeys: new Set() });
    // An empty folder gets its empty files once; then nothing changes.
    expect(result.changed).toBe(true);
    expect((await runExport({ source: stub([]), dir, curatedKeys: new Set() })).changed).toBe(
      false,
    );
  });

  it('never writes a blind line, a row text, or a mention into the report', async () => {
    const hostile = lines('blind', 1)[0]!;
    const rows = [
      ...everyKind,
      raw({ text: `${hostile} @someone <img src=x> \`code\``, parsed: reading({ item: 'sauce' }) }),
    ];
    const { report } = await runExport({ source: stub(rows), dir, curatedKeys: new Set() });
    for (const text of [...blindLines, ...tuneLines, hostile, '@someone', '<img', 'invented']) {
      expect(report).not.toContain(text);
    }
    expect(report).toContain('### Rows by kind');
    expect(report).toContain('corrections-blind (blind, counts only)');
    expect(report).toContain('| address');
    expect(read(FILES.report)).toBe(report);
  });

  it('stops at the row cap and says so', async () => {
    const many = Array.from({ length: MAX_ROWS + 3 }, (_, i) => raw({ text: `${i + 1} g salt` }));
    const { rowsRead, report } = await runExport({
      source: stub(many),
      dir,
      curatedKeys: new Set(),
    });
    expect(rowsRead).toBe(MAX_ROWS);
    expect(report).toContain('The row cap was reached');
  });

  it('refuses a broken state file', async () => {
    writeFileSync(join(dir, FILES.state), JSON.stringify({ newestExported: '../../x' }));
    await expect(runExport({ source: stub([]), dir, curatedKeys: new Set() })).rejects.toThrow(
      'bad date',
    );
  });
});

describe('runExport: shared import fixes', () => {
  const entry = (text: string) => ({
    kind: 'fixed_reading',
    original_text: text,
    parser_version: '9',
    parsed: reading({ unit: 'tbsp', item: 'invented sauce' }),
    corrected: { quantity: 4, quantityMax: null, unit: 'tbsp', note: null },
    flag_reasons: [],
  });
  const withFeedback = (feedback: FeedbackRow[] | null): ExportSource => ({
    ...stub([]),
    fetchFeedbackSince: vi.fn(async () => feedback),
  });

  it('turns shared fixes into fixtures in the tune or blind share, and counts them', async () => {
    const source = withFeedback([
      {
        corrections: JSON.stringify([entry(tuneLines[0]!), entry(blindLines[0]!), 'junk']),
        day: '2026-11-20',
      },
    ]);
    const result = await runExport({ source, dir, curatedKeys: new Set() });
    expect(json<{ raw: string; shape: string }[]>(FILES.tune).map((f) => f.raw)).toEqual([
      tuneLines[0],
    ]);
    expect(json<{ raw: string }[]>(FILES.blind).map((f) => f.raw)).toEqual([blindLines[0]]);
    expect(json(FILES.state)).toMatchObject({ newestExported: '2026-11-20' });
    expect(result.report).toContain('Shared import fixes: 2 corrections read');
    expect(result.report).toContain('1 entries had the wrong shape');
    for (const text of [tuneLines[0]!, blindLines[0]!]) expect(result.report).not.toContain(text);
  });

  it('carries on and says so when this login cannot read the view', async () => {
    const { report } = await runExport({
      source: withFeedback(null),
      dir,
      curatedKeys: new Set(),
    });
    expect(report).toContain('not readable by this login');
  });
});

describe('dayBefore', () => {
  it.each([
    ['2026-11-15', '2026-11-14'],
    ['2026-03-01', '2026-02-28'],
    ['2026-01-01', '2025-12-31'],
  ])('%s -> %s', (date, want) => {
    expect(dayBefore(date)).toBe(want);
  });
});
