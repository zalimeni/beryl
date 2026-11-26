import { describe, expect, it } from 'vitest';
import {
  MAX_OVERRIDES,
  overridesForLines,
  overridesFromLines,
  parseOverrides,
  serializeOverrides,
  type LineOverride,
} from './buy-as-overrides';

describe('serializeOverrides and parseOverrides', () => {
  it.each<[string, LineOverride[]]>([
    ['none', []],
    ['one', [{ text: 'garlic', occurrence: 1, kind: 'pantry' }]],
    [
      'two of the same text',
      [
        { text: 'garlic', occurrence: 1, kind: 'pantry' },
        { text: 'garlic', occurrence: 2, kind: 'whole' },
      ],
    ],
    [
      'text with quotes and unicode',
      [{ text: '1 "big" crème fraîche', occurrence: 1, kind: 'measured' }],
    ],
  ])('round trips %s', (_name, overrides) => {
    expect(parseOverrides(serializeOverrides(overrides))).toEqual(overrides);
  });

  it('writes nothing for no overrides', () => {
    expect(serializeOverrides([])).toBe('');
  });

  it('refuses more overrides than there can be lines', () => {
    const many = Array.from({ length: MAX_OVERRIDES + 1 }, (_, i) => ['x' + i, 1, 'pantry']);
    expect(parseOverrides(JSON.stringify(many))).toBeNull();
  });
});

describe('overridesFromLines', () => {
  it.each([
    ['no override', [{ position: 0, original_text: 'a', buy_as: null }], ''],
    [
      'the place counts by position, not by the order given',
      [
        { position: 2, original_text: 'garlic', buy_as: 'whole' as const },
        { position: 0, original_text: 'garlic', buy_as: null },
        { position: 1, original_text: 'onion', buy_as: null },
      ],
      JSON.stringify([['garlic', 2, 'whole']]),
    ],
  ])('reads %s', (_name, lines, expected) => {
    expect(overridesFromLines(lines)).toBe(expected);
  });
});

describe('overridesForLines', () => {
  const all: LineOverride[] = [
    { text: 'garlic', occurrence: 2, kind: 'whole' },
    { text: 'gone', occurrence: 1, kind: 'pantry' },
    { text: 'onion', occurrence: 1, kind: 'measured' },
  ];

  it('keeps only the overrides that name a line, in line order', () => {
    expect(overridesForLines(['onion', 'garlic', 'garlic'], all)).toEqual([
      { text: 'onion', occurrence: 1, kind: 'measured' },
      { text: 'garlic', occurrence: 2, kind: 'whole' },
    ]);
  });

  it('drops an override whose place no longer exists', () => {
    expect(overridesForLines(['garlic'], all)).toEqual([]);
  });
});
