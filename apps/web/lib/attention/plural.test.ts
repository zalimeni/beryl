import { describe, expect, it } from 'vitest';
import { badgeLabel, countPhrase, summarySentence, toAttentionSummary } from './plural';

describe('countPhrase', () => {
  it.each([
    [0, 'line', undefined, '0 lines'],
    [1, 'line', undefined, '1 line'],
    [2, 'line', undefined, '2 lines'],
    [1, 'person', 'people', '1 person'],
    [3, 'person', 'people', '3 people'],
  ])('%i %s gives "%s"', (count, singular, plural, expected) => {
    expect(countPhrase(count, singular, plural)).toBe(expected);
  });
});

describe('badgeLabel', () => {
  it.each([
    [1, '1 item'],
    [2, '2 items'],
    [12, '12 items'],
  ])('%i gives "%s"', (count, expected) => {
    expect(badgeLabel(count)).toBe(expected);
  });
});

describe('toAttentionSummary', () => {
  it('counts recipes with flagged lines plus open items in the badge, not lines', () => {
    expect(
      toAttentionSummary({ recipes_with_flagged_lines: 2, flagged_lines: 9, open_items: 3 }),
    ).toEqual({ recipesWithFlaggedLines: 2, flaggedLines: 9, openItems: 3, badgeCount: 5 });
  });
});

describe('summarySentence', () => {
  const summary = (recipes: number, lines: number, items: number) =>
    toAttentionSummary({
      recipes_with_flagged_lines: recipes,
      flagged_lines: lines,
      open_items: items,
    });

  it.each([
    [summary(0, 0, 0), null],
    [summary(1, 1, 0), '1 ingredient line in 1 recipe to check.'],
    [summary(2, 5, 0), '5 ingredient lines in 2 recipes to check.'],
    [summary(0, 0, 1), '1 other item to check.'],
    [summary(2, 5, 3), '5 ingredient lines in 2 recipes and 3 other items to check.'],
  ])('reads well for %j', (input, expected) => {
    expect(summarySentence(input)).toBe(expected);
  });
});
