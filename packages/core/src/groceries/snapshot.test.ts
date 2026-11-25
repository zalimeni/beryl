import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { BERYL_MARKER } from './combine';
import {
  lineIdFromUrl,
  MARKER,
  normalizeGroceryTitle,
  parseCompleted,
  parseCompletionDate,
  PUSH_ISO_DATE_TIME,
  preparePush,
  prepareSnapshot,
  SNAPSHOT_LIMITS,
  type SnapshotEntry,
} from './snapshot';

const NOW = new Date('2026-11-15T12:00:00Z');

function open(title: string, extra: Partial<SnapshotEntry> = {}): SnapshotEntry {
  const norm = normalizeGroceryTitle(title);
  return {
    key: `t:${norm}`,
    title,
    norm,
    notes: null,
    completed: false,
    completed_at: null,
    ...extra,
  };
}

describe('normalizeGroceryTitle', () => {
  it.each([
    ['Milk', 'milk'],
    ['  Whole   Milk ', 'whole milk'],
    ['EGGS\t(12)', 'eggs (12)'],
    ['Ba​nanas', 'bananas'],
    ['Café', 'café'],
    ['‮Oats', 'oats'],
  ])('%j becomes %j', (input, expected) => {
    expect(normalizeGroceryTitle(input)).toBe(expected);
  });
});

describe('parseCompleted', () => {
  it.each([
    [true, true],
    [false, false],
    [1, true],
    [0, false],
    ['true', true],
    ['Yes', true],
    ['no', false],
    ['', false],
    ['maybe', null],
    [undefined, null],
    [null, null],
    [2, null],
  ])('%j is %j', (input, expected) => {
    expect(parseCompleted(input)).toBe(expected);
  });
});

describe('parseCompletionDate', () => {
  it.each([
    ['2026-11-14T09:30:00Z', '2026-11-14T09:30:00.000Z'],
    ['2026-11-14T09:30:00-08:00', '2026-11-14T17:30:00.000Z'],
    ['2026-11-14T09:30-0800', '2026-11-14T17:30:00.000Z'],
    ['2026-11-14 09:30:00+01:00', '2026-11-14T08:30:00.000Z'],
    ['2026-11-14T09:30:00.123Z', '2026-11-14T09:30:00.123Z'],
    ['2026-11-14T09:30:00', null],
    ['Nov 14, 2026 at 9:30 AM', null],
    ['1999-12-31T23:59:59Z', null],
    ['2026-11-17T12:00:00Z', null],
    [1731576600000, null],
    ['', null],
  ])('%j reads as %j', (input, expected) => {
    expect(parseCompletionDate(input, NOW)).toBe(expected);
  });
});

describe('prepareSnapshot', () => {
  it.each<[string, unknown[], SnapshotEntry[], number]>([
    ['empty list', [], [], 0],
    ['one open item', [{ title: 'Milk' }], [open('Milk')], 0],
    ['a bare string is an open item', ['Milk'], [open('Milk')], 0],
    [
      'a completed item with a date',
      [{ title: 'Milk', completed: true, completedAt: '2026-11-14T09:30:00Z' }],
      [open('Milk', { completed: true, completed_at: '2026-11-14T09:30:00.000Z' })],
      0,
    ],
    [
      'a completed item with no date',
      [{ title: 'Milk', completed: 'Yes' }],
      [open('Milk', { completed: true })],
      0,
    ],
    [
      'a date with no flag means completed',
      [{ title: 'Milk', completedAt: '2026-11-14T09:30:00Z' }],
      [open('Milk', { completed: true, completed_at: '2026-11-14T09:30:00.000Z' })],
      0,
    ],
    [
      'an open item drops a stray date',
      [{ title: 'Milk', completed: false, completedAt: '2026-11-14T09:30:00Z' }],
      [open('Milk')],
      0,
    ],
    [
      'case and whitespace copies are one item, first open copy names it',
      [{ title: 'milk' }, { title: '  MILK ' }],
      [open('milk')],
      0,
    ],
    [
      'duplicate open titles are one item',
      [{ title: 'Eggs' }, { title: 'Eggs' }, { title: 'Bread' }],
      [open('Eggs'), open('Bread')],
      0,
    ],
    [
      're-added after buying: open, and the purchase date is kept',
      [
        { title: 'Milk', completed: true, completedAt: '2026-11-14T09:30:00Z' },
        { title: 'Milk', completed: false },
      ],
      [open('Milk', { completed_at: '2026-11-14T09:30:00.000Z' })],
      0,
    ],
    [
      'two completed copies keep the latest date',
      [
        { title: 'Milk', completed: true, completedAt: '2026-11-10T09:30:00Z' },
        { title: 'Milk', completed: true, completedAt: '2026-11-14T09:30:00Z' },
      ],
      [open('Milk', { completed: true, completed_at: '2026-11-14T09:30:00.000Z' })],
      0,
    ],
    [
      'an id makes the key, so a rename keeps the item',
      [{ title: 'Oat milk', id: 'R-1' }],
      [open('Oat milk', { key: 'id:R-1' })],
      0,
    ],
    [
      'two items with the same title and different ids stay apart',
      [
        { title: 'Milk', id: 'R-1' },
        { title: 'Milk', id: 'R-2' },
      ],
      [open('Milk', { key: 'id:R-1' }), open('Milk', { key: 'id:R-2' })],
      0,
    ],
    [
      'a blank or overlong id falls back to the title',
      [
        { title: 'Milk', id: '  ' },
        { title: 'Eggs', id: 'x'.repeat(SNAPSHOT_LIMITS.id + 1) },
      ],
      [open('Milk'), open('Eggs')],
      0,
    ],
    [
      'notes are cleaned and kept',
      [{ title: 'Milk', notes: ' 2\u0007 litres ' }],
      [open('Milk', { notes: '2 litres' })],
      0,
    ],
    [
      'items with no usable title are skipped',
      [{ title: '' }, { title: '​' }, { name: 'Milk' }, 42, null, ['Milk'], { title: 'Tea' }],
      [open('Tea')],
      6,
    ],
  ])('%s', (_name, input, entries, skipped) => {
    expect(prepareSnapshot(input, NOW)).toEqual({ entries, skipped });
  });

  it('cuts long titles and notes to the limits', () => {
    const { entries } = prepareSnapshot([{ title: 'a'.repeat(300), notes: 'b'.repeat(600) }], NOW);
    expect(entries[0]?.title).toHaveLength(SNAPSHOT_LIMITS.title);
    expect(entries[0]?.notes).toHaveLength(SNAPSHOT_LIMITS.notes);
  });

  it('gives the same entries for the same input', () => {
    const input = [{ title: 'Milk' }, { title: 'Eggs', completed: true }];
    expect(prepareSnapshot(input, NOW)).toEqual(prepareSnapshot(structuredClone(input), NOW));
  });
});

const LINE = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';

describe('v2 push helpers', () => {
  it('uses the same marker as combine.ts', () => {
    expect(MARKER).toBe(BERYL_MARKER);
  });

  it.each<[unknown, string | null]>([
    [`https://app.example.test/plan?line=${LINE}`, LINE],
    [`/recipes/abc?x=1&line=${LINE.toUpperCase()}`, LINE],
    [`/plan?line=${LINE}#top`, LINE],
    ['/plan?line=not-a-uuid', null],
    ['/plan', null],
    ['', null],
    [undefined, null],
    [42, null],
    [`/plan?line=${LINE}&pad=${'x'.repeat(500)}`, null],
  ])('lineIdFromUrl(%j) is %j', (url, expected) => {
    expect(lineIdFromUrl(url)).toBe(expected);
  });
});

describe('the push date rule', () => {
  it('is the pattern in the push migration', () => {
    const dir = new URL('../../../../supabase/migrations/', import.meta.url);
    const file = readdirSync(dir).find((name) => name.endsWith('_grocery_sync_push_v2.sql'));
    const sql = readFileSync(new URL(file ?? 'missing', dir), 'utf8');
    const pattern = /c_iso constant text :=\s*'([^']+)'/.exec(sql)?.[1];
    expect(pattern).toBe(PUSH_ISO_DATE_TIME.source.replace(/\\\./g, '\\.'));
  });

  it.each<[string, string | null]>([
    ['2026-11-14T09:30:00-08:00', '2026-11-14T17:30:00.000Z'],
    ['2026-11-14 09:30:00Z', '2026-11-14T09:30:00.000Z'],
    ['2026-11-14t09:30:00z', '2026-11-14T09:30:00.000Z'],
    ['2026-11-14T09:30:00', null],
    ['yesterday', null],
  ])('sends %j as %j', (completedAt, expected) => {
    const url = `/plan?line=${LINE}`;
    const { items } = preparePush([{ title: 'x', url, completedAt }], 'marked', NOW);
    expect(items[0]?.completedAt).toBe(expected);
    if (expected !== null) expect(PUSH_ISO_DATE_TIME.test(expected)).toBe(true);
  });
});
