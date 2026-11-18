import { describe, expect, it } from 'vitest';
import {
  batchIds,
  BULK_BATCH_SIZE,
  bulkStatusMessage,
  MAX_BULK_RECIPES,
  parseBulkStatusInput,
  selectionLabel,
} from './bulk-status';

const a = '00000000-0000-4000-8000-00000000000a';
const b = '00000000-0000-4000-8000-00000000000b';

function form(ids: readonly string[], status?: string): FormData {
  const data = new FormData();
  for (const id of ids) data.append('id', id);
  if (status !== undefined) data.set('status', status);
  return data;
}

function uuid(n: number): string {
  return `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
}

describe('parseBulkStatusInput', () => {
  it.each([
    ['one id', [a], 'keep', { ok: true, ids: [a], status: 'keep' }],
    ['two ids', [a, b], 'retired', { ok: true, ids: [a, b], status: 'retired' }],
    ['a repeated id', [a, a, b], 'to_try', { ok: true, ids: [a, b], status: 'to_try' }],
    ['no ids', [], 'keep', { ok: false, message: 'Select at least one recipe.' }],
    ['a bad id', [a, 'nope'], 'keep', { ok: false, message: 'Choose to try, keep, or retired.' }],
    ['no status', [a], undefined, { ok: false, message: 'Choose to try, keep, or retired.' }],
    ['an unknown status', [a], 'maybe', { ok: false, message: 'Choose to try, keep, or retired.' }],
  ] as const)('reads %s', (_label, ids, status, expected) => {
    expect(parseBulkStatusInput(form(ids, status))).toEqual(expected);
  });

  it('allows the most the list shows', () => {
    const ids = Array.from({ length: MAX_BULK_RECIPES }, (_, n) => uuid(n));
    expect(parseBulkStatusInput(form(ids, 'keep'))).toMatchObject({ ok: true });
  });

  it('refuses more than that', () => {
    const ids = Array.from({ length: MAX_BULK_RECIPES + 1 }, (_, n) => uuid(n));
    expect(parseBulkStatusInput(form(ids, 'keep'))).toEqual({
      ok: false,
      message: `Select at most ${MAX_BULK_RECIPES} recipes.`,
    });
  });
});

describe('batchIds', () => {
  it.each([
    [0, []],
    [1, [1]],
    [200, [200]],
    [201, [200, 1]],
    [1000, [200, 200, 200, 200, 200]],
  ])('splits %i ids into batches of %j', (count, sizes) => {
    const ids = Array.from({ length: count }, (_, n) => uuid(n));
    const batches = batchIds(ids);
    expect(batches.map((batch) => batch.length)).toEqual(sizes);
    expect(batches.flat()).toEqual(ids);
    expect(Math.max(0, ...sizes)).toBeLessThanOrEqual(BULK_BATCH_SIZE);
  });
});

describe('bulkStatusMessage', () => {
  it.each([
    [50, 50, 'keep', 'Marked 50 recipes as keep.'],
    [1, 1, 'to_try', 'Marked 1 recipe as to try.'],
    [2, 2, 'retired', 'Marked 2 recipes as retired.'],
    [3, 5, 'keep', 'Marked 3 of 5 recipes as keep. The rest were not found.'],
    [0, 4, 'keep', 'No recipes changed. They may have been deleted.'],
  ] as const)('for %i of %i as %s', (changed, requested, status, expected) => {
    expect(bulkStatusMessage(changed, requested, status)).toBe(expected);
  });
});

describe('selectionLabel', () => {
  it.each([
    [0, 'None selected'],
    [1, '1 selected'],
    [50, '50 selected'],
  ])('for %i is %j', (count, expected) => {
    expect(selectionLabel(count)).toBe(expected);
  });
});
