import { describe, expect, it } from 'vitest';
import { editorLines, sheetValuesFromText } from './editor-lines';

describe('editorLines', () => {
  it('lists ingredient lines with their place, and skips blanks and headers', () => {
    const lines = editorLines('For the sauce:\n2 tbsp olive oil\n\n  1 onion  ');
    expect(lines.map((l) => [l.index, l.text])).toEqual([
      [1, '2 tbsp olive oil'],
      [3, '1 onion'],
    ]);
  });

  it('marks a line the parser is unsure about', () => {
    const [good, doubtful] = editorLines('2 eggs\nsalt and pepper');
    expect(good?.needsCheck).toBe(false);
    expect(doubtful?.needsCheck).toBe(true);
  });
});

describe('sheetValuesFromText', () => {
  it.each([
    [
      '2 tins chickpeas, drained',
      { amount: '2', unit: 'can', ingredient: 'chickpea', note: 'drained' },
    ],
    ['3-4 cloves garlic', { amount: '3-4', unit: 'clove', ingredient: 'garlic', note: '' }],
    ['1 1/2 cups flour', { amount: '1 1/2', unit: 'cup', ingredient: 'flour', note: '' }],
  ])('%s', (text, expected) => {
    expect(sheetValuesFromText(text)).toMatchObject(expected);
  });
});
