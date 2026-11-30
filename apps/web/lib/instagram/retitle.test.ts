import type { CaptionReading } from '@beryl/core';
import { describe, expect, it } from 'vitest';
import {
  retitleFor,
  retitleResultText,
  selectRetitles,
  unescapeCaption,
  type ReadCaption,
  type RetitleRow,
} from './retitle';

// Synthetic captions only.

const LIST =
  'Ingredients:\n1 cup red lentils\n1 onion, chopped\n2 tsp cumin\n\nMethod:\n1. Fry it.';
const HOOK = 'Would you try these lentil boats?';
const CAPTION = `${HOOK}\n\n${LIST}`;

const reads =
  (title: string): ReadCaption =>
  () => ({ kind: 'recipe', recipe: { title, ingredients: [], steps: [] } });
const noRecipe: ReadCaption = (): CaptionReading => ({ kind: 'no-recipe' });
const failed: ReadCaption = (): CaptionReading => ({ kind: 'failed', reason: 'recipe-not-parsed' });

const row = (over: Partial<RetitleRow> = {}): RetitleRow => ({
  id: 'r1',
  title: HOOK,
  reviewedAt: null,
  content: CAPTION,
  ...over,
});

describe('retitleFor', () => {
  it.each<[string, Partial<RetitleRow>, ReadCaption, string | null]>([
    ['the title is still the old reading', {}, reads('Lentil boats'), 'Lentil boats'],
    ['a reviewed recipe', { reviewedAt: '2026-11-20T10:00:00Z' }, reads('Lentil boats'), null],
    ['a title a person typed', { title: 'Our lentil boats' }, reads('Lentil boats'), null],
    ['a title that differs by a character', { title: `${HOOK} ` }, reads('Lentil boats'), null],
    ['the new reader gives the same title', {}, reads(HOOK), null],
    ['the new reader gives a blank title', {}, reads('  '), null],
    ['the new reader finds no recipe', {}, noRecipe, null],
    ['the new reader fails', {}, failed, null],
    [
      'a caption the old reader found no recipe in',
      { title: 'Linked blog title', content: 'Soup recipe on the blog\nhttps://example.test/soup' },
      reads('Soup'),
      null,
    ],
    [
      'a caption with Markdown escapes',
      { content: `${HOOK}\n\n${LIST}\n\\- 2 \\* 3` },
      reads('Lentil boats'),
      'Lentil boats',
    ],
  ])('%s', (_name, over, read, expected) => {
    expect(retitleFor(row(over), read)?.to ?? null).toBe(expected);
  });

  it('says which title it replaces', () => {
    expect(retitleFor(row(), reads('Lentil boats'))).toEqual({
      id: 'r1',
      from: HOOK,
      to: 'Lentil boats',
    });
  });

  it('gives the new reader the caption without Markdown escapes', () => {
    let seen = '';
    retitleFor(row({ content: `${CAPTION}\n\\# not a heading` }), (caption) => {
      seen = caption;
      return { kind: 'no-recipe' };
    });
    expect(seen).toContain('# not a heading');
    expect(seen).not.toContain('\\');
  });

  it('works with the real reader: a changed title differs from the old one', () => {
    const result = retitleFor(row());
    if (result !== null) expect(result.to).not.toBe(HOOK);
  });
});

describe('selectRetitles', () => {
  it('keeps only the recipes that qualify, in order', () => {
    const rows = [
      row({ id: 'a' }),
      row({ id: 'b', reviewedAt: '2026-11-20T10:00:00Z' }),
      row({ id: 'c', title: 'Typed by hand' }),
      row({ id: 'd' }),
    ];
    expect(selectRetitles(rows, reads('Lentil boats')).map((change) => change.id)).toEqual([
      'a',
      'd',
    ]);
  });
});

describe('unescapeCaption', () => {
  it.each([
    ['a backslash', 'a \\\\ b', 'a \\ b'],
    ['an asterisk', '2 \\* 3', '2 * 3'],
    ['a leading dash', '\\- one', '- one'],
    ['a leading number', '\\1. one', '1. one'],
    ['a heading mark', '\\# one', '# one'],
    ['text with no escapes', 'plain text', 'plain text'],
  ])('%s', (_name, input, expected) => {
    expect(unescapeCaption(input)).toBe(expected);
  });
});

describe('retitleResultText', () => {
  it.each([
    [0, 'Changed 0 titles.'],
    [1, 'Changed 1 title.'],
    [78, 'Changed 78 titles.'],
  ])('%i', (count, expected) => {
    expect(retitleResultText(count)).toBe(expected);
  });

  it('says when more are left', () => {
    expect(retitleResultText(300, true)).toBe('Changed 300 titles. Press again for the rest.');
  });
});
