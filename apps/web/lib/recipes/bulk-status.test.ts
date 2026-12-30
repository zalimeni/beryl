import { describe, expect, it } from 'vitest';
import {
  batchIds,
  BULK_BATCH_SIZE,
  bulkStatusMessage,
  bulkTagMessage,
  MAX_BULK_RECIPES,
  parseBulkStatusInput,
  parseBulkTagInput,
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
    ['two ids', [a, b], 'keep', { ok: true, ids: [a, b], status: 'keep' }],
    ['a repeated id', [a, a, b], 'to_try', { ok: true, ids: [a, b], status: 'to_try' }],
    ['no ids', [], 'keep', { ok: false, message: 'Select at least one recipe.' }],
    ['a bad id', [a, 'nope'], 'keep', { ok: false, message: 'Choose to try or keep.' }],
    ['no status', [a], undefined, { ok: false, message: 'Choose to try or keep.' }],
    ['an unknown status', [a], 'maybe', { ok: false, message: 'Choose to try or keep.' }],
    ['the old status', [a], 'retired', { ok: false, message: 'Choose to try or keep.' }],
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
    [2, 2, 'to_try', 'Marked 2 recipes as to try.'],
    [3, 5, 'keep', 'Marked 3 of 5 recipes as keep. The rest were not found.'],
    [0, 4, 'keep', 'No recipes changed. They may have been deleted.'],
  ] as const)('for %i of %i as %s', (changed, requested, status, expected) => {
    expect(bulkStatusMessage(changed, requested, status)).toBe(expected);
  });
});

describe('parseBulkTagInput', () => {
  function tagForm(ids: readonly string[], tag: string, tagAction = 'add'): FormData {
    const data = form(ids);
    data.set('tag', tag);
    data.set('tagAction', tagAction);
    return data;
  }

  it.each([
    ['a tag, cleaned', '  Bad   Title ', 'add', { tag: 'bad title', present: true }],
    ['a removal', 'bad title', 'remove', { tag: 'bad title', present: false }],
    ['a removal of a course word', 'Dinner', 'remove', { tag: 'dinner', present: false }],
  ])('reads %s', (_label, tag, action, expected) => {
    expect(parseBulkTagInput(tagForm([a, a, b], tag, action))).toEqual({
      ok: true,
      ids: [a, b],
      ...expected,
    });
  });

  it.each([
    ['no ids', [], 'x', 'add', 'Select at least one recipe.'],
    ['a bad id', ['nope'], 'x', 'add', 'Something went wrong. Try again.'],
    ['an unknown action', [a], 'x', 'toggle', 'Something went wrong. Try again.'],
    ['an empty tag', [a], '  ', 'add', 'Type a tag.'],
    ['two tags', [a], 'a, b', 'add', 'Type one tag. A tag cannot have a comma.'],
    ['a long tag', [a], 'x'.repeat(41), 'add', 'Keep the tag to 40 characters or fewer.'],
    [
      'a course word',
      [a],
      'Dinner',
      'add',
      '“dinner” is a course, not a tag. Set courses in the recipe editor.',
    ],
  ])('refuses %s', (_label, ids, tag, action, message) => {
    expect(parseBulkTagInput(tagForm(ids, tag, action))).toEqual({ ok: false, message });
  });
});

describe('bulkTagMessage', () => {
  it.each([
    [3, 3, true, 'Added “x” to 3 recipes.'],
    [1, 2, true, 'Added “x” to 1 recipe. The rest already had it or were not found.'],
    [0, 2, true, 'No change. None of these recipes needed “x” added.'],
    [2, 2, false, 'Removed “x” from 2 recipes.'],
    [1, 2, false, 'Removed “x” from 1 recipe. The rest did not have it or were not found.'],
    [0, 2, false, 'No change. None of these recipes had “x”.'],
  ])('for %i of %i, adding %s', (changed, requested, present, expected) => {
    expect(bulkTagMessage(changed, requested, 'x', present)).toBe(expected);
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
