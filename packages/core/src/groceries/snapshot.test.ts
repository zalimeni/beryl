import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { BERYL_MARKER } from './combine';
import {
  lineIdFromUrl,
  MARKER,
  parseCompleted,
  parseCompletionDate,
  PUSH_ISO_DATE_TIME,
  preparePush,
} from './snapshot';

const NOW = new Date('2026-11-15T12:00:00Z');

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
