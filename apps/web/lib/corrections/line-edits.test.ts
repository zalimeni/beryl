import { describe, expect, it } from 'vitest';
import { PARSER_VERSION } from '@beryl/core';
import { buildLineEdits, findEditedLines, MAX_COMPARED_LINES } from './line-edits';

const old = (...texts: string[]) => texts.map((original_text) => ({ original_text }));
const texts = (lines: { original_text: string }[]) => lines.map((line) => line.original_text);

describe('findEditedLines', () => {
  it.each([
    ['nothing changed', ['a', 'b'], ['a', 'b'], []],
    ['one line rewritten', ['a', 'b', 'c'], ['a', 'B!', 'c'], ['b']],
    ['two lines rewritten', ['a', 'b', 'c'], ['A', 'b', 'C'], ['a', 'c']],
    ['a line added', ['a', 'b'], ['a', 'x', 'b'], []],
    ['a line removed', ['a', 'b', 'c'], ['a', 'c'], []],
    ['lines moved', ['a', 'b', 'c'], ['c', 'a', 'b'], []],
    ['a rewrite next to an added line', ['a', 'b'], ['a', 'b2', 'x'], ['b']],
    ['more old lines than new in a gap', ['a', 'b', 'c', 'd'], ['a', 'x', 'd'], ['b']],
    ['every line rewritten', ['a', 'b'], ['x', 'y'], ['a', 'b']],
    ['all lines removed', ['a', 'b'], [], []],
    ['a new recipe', [], ['a'], []],
    ['only spacing changed', ['2  cups flour '], ['2 cups flour'], []],
    ['a repeated line', ['a', 'a', 'b'], ['a', 'z', 'b'], ['a']],
  ])('%s', (_label, before, after, expected) => {
    expect(texts(findEditedLines(old(...before), after))).toEqual(expected);
  });

  it('returns the old line objects themselves', () => {
    const lines = old('a', 'b');
    expect(findEditedLines(lines, ['a', 'c'])[0]).toBe(lines[1]);
  });

  it('compares only the first lines of a very long recipe', () => {
    const many = Array.from({ length: MAX_COMPARED_LINES + 5 }, (_, i) => `line ${i}`);
    const changed = [...many];
    changed[MAX_COMPARED_LINES + 1] = 'changed';
    expect(findEditedLines(old(...many), changed)).toEqual([]);
  });
});

describe('buildLineEdits', () => {
  it('builds the first reading from the old text with the current parser', () => {
    const edits = buildLineEdits(
      [
        {
          id: 'l1',
          original_text: '2 tbsp olive oil',
          needs_review: false,
          canonical_ingredient_id: 'x',
        },
        {
          id: 'l2',
          original_text: '1 cup zorblat',
          needs_review: true,
          canonical_ingredient_id: null,
        },
      ],
      ['2 tbsp olive oil', '1 cup sugar'],
    );
    expect(edits).toEqual([
      {
        line_id: 'l2',
        original_text: '1 cup zorblat',
        parsed: expect.objectContaining({ quantity: 1, unit: 'cup', item: 'zorblat' }),
        parser_version: PARSER_VERSION,
        flag_reasons: expect.arrayContaining(['unmatched-item']),
      },
    ]);
  });

  it('is plain JSON', () => {
    const edits = buildLineEdits(
      [
        {
          id: 'l1',
          original_text: '1 (14 oz) can beans',
          needs_review: false,
          canonical_ingredient_id: null,
        },
      ],
      ['1 can beans'],
    );
    expect(JSON.parse(JSON.stringify(edits))).toEqual(edits);
  });
});
