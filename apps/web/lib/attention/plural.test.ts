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
  it.each([
    [2, 9, 3, 0, 0, 5],
    [3, 0, 0, 40, 0, 3],
    [1, 1, 0, 12, 0, 1],
    [0, 0, 2, 7, 0, 2],
    // A recipe missing a part counts once, with or without a flagged line.
    [2, 9, 3, 0, 4, 9],
    [0, 0, 0, 0, 2, 2],
  ])(
    '%i recipes, %i lines, %i items, and %i new wordings, with %i needing a check, give a badge of %i',
    (recipes, lines, items, wordings, missing, badge) => {
      expect(
        toAttentionSummary({
          recipes_with_flagged_lines: recipes,
          flagged_lines: lines,
          open_items: items,
          unmatched_wordings: wordings,
          recipes_with_lines_to_fix: Math.min(recipes, lines),
          recipes_missing_parts: missing,
          recipes_needing_check: badge - items,
        }),
      ).toEqual({
        recipesWithFlaggedLines: recipes,
        recipesWithLinesToFix: Math.min(recipes, lines),
        flaggedLines: lines,
        openItems: items,
        unmatchedWordings: wordings,
        recipesMissingParts: missing,
        badgeCount: badge,
      });
    },
  );
});

describe('summarySentence', () => {
  const summary = (recipes: number, lines: number, items: number, missing = 0) =>
    toAttentionSummary({
      recipes_with_flagged_lines: recipes,
      flagged_lines: lines,
      open_items: items,
      unmatched_wordings: 0,
      recipes_with_lines_to_fix: recipes,
      recipes_missing_parts: missing,
      recipes_needing_check: recipes + missing,
    });

  it.each([
    [summary(0, 0, 0), null],
    [summary(1, 1, 0), '1 ingredient line in 1 recipe to check.'],
    [summary(2, 5, 0), '5 ingredient lines in 2 recipes to check.'],
    [summary(0, 0, 1), '1 other item to check.'],
    [summary(0, 0, 0, 1), '1 recipe with a missing part to check.'],
    [summary(0, 0, 1, 2), '2 recipes with a missing part and 1 other item to check.'],
    [summary(2, 5, 3), '5 ingredient lines in 2 recipes and 3 other items to check.'],
  ])('reads well for %j', (input, expected) => {
    expect(summarySentence(input)).toBe(expected);
  });
});
