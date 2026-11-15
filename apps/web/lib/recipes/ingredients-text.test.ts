import { parseIngredientBlock } from '@beryl/core';
import { describe, expect, it } from 'vitest';
import { groupBySection, ingredientsToText, sectionHeaderLine } from './ingredients-text';

const line = (position: number, section: string | null, text: string) => ({
  position,
  section,
  original_text: text,
});

describe('sectionHeaderLine', () => {
  it.each([
    ['sauce', 'Sauce:'],
    ['dry mix', 'Dry mix:'],
    ['the sauce and the glaze for later', 'For the the sauce and the glaze for later:'],
  ])('writes a header for %j', (section, expected) => {
    const header = sectionHeaderLine(section);
    expect(header).toBe(expected);
    expect(parseIngredientBlock(`${header}\n1 cup rice`)[0]?.section).toBe(section);
  });
});

describe('ingredientsToText', () => {
  it('returns an empty string for no lines', () => {
    expect(ingredientsToText([])).toBe('');
  });

  it('joins lines without sections one per line', () => {
    expect(ingredientsToText([line(0, null, '1 onion, diced'), line(1, null, '2 tbsp oil')])).toBe(
      '1 onion, diced\n2 tbsp oil',
    );
  });

  it('sorts by position', () => {
    expect(ingredientsToText([line(1, null, 'b'), line(0, null, 'a')])).toBe('a\nb');
  });

  it('adds a header where the section changes', () => {
    expect(
      ingredientsToText([
        line(0, null, '1 onion'),
        line(1, 'sauce', '1 cup stock'),
        line(2, 'sauce', '1 tbsp flour'),
        line(3, 'topping', '2 tbsp parsley'),
      ]),
    ).toBe('1 onion\nSauce:\n1 cup stock\n1 tbsp flour\nTopping:\n2 tbsp parsley');
  });

  it('returns to no section with an Ingredients header', () => {
    const text = ingredientsToText([line(0, 'sauce', '1 cup stock'), line(1, null, '1 onion')]);
    expect(text).toBe('Sauce:\n1 cup stock\nIngredients:\n1 onion');
    expect(parseIngredientBlock(text).map((parsed) => parsed.section)).toEqual(['sauce', null]);
  });

  it('keeps the original text exactly, including odd spacing inside the line', () => {
    expect(ingredientsToText([line(0, null, '1  cup   flour (sifted)')])).toBe(
      '1  cup   flour (sifted)',
    );
  });

  it('round-trips through the parser: same sections and same original text', () => {
    const typed = [
      '1 lb potatoes, cubed',
      'salt to taste',
      'For the sauce:',
      '2 tbsp butter',
      '1 cup milk',
      'Topping:',
      '1/2 cup breadcrumbs',
    ].join('\n');
    const parsed = parseIngredientBlock(typed);
    const rebuilt = ingredientsToText(
      parsed.map((p) => line(p.position, p.section, p.originalText)),
    );
    const again = parseIngredientBlock(rebuilt);
    expect(again.map((p) => [p.position, p.section, p.originalText])).toEqual(
      parsed.map((p) => [p.position, p.section, p.originalText]),
    );
  });
});

describe('groupBySection', () => {
  it('returns no groups for no lines', () => {
    expect(groupBySection([])).toEqual([]);
  });

  it('groups neighbours that share a section, in position order', () => {
    const groups = groupBySection([
      line(2, 'sauce', 'c'),
      line(0, null, 'a'),
      line(1, 'sauce', 'b'),
      line(3, null, 'd'),
    ]);
    expect(groups.map((group) => [group.section, group.lines.map((l) => l.original_text)])).toEqual(
      [
        [null, ['a']],
        ['sauce', ['b', 'c']],
        [null, ['d']],
      ],
    );
  });
});
