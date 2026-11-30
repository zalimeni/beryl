import { describe, expect, it } from 'vitest';
import { oldCaptionTitle } from './old-title';

// Synthetic captions. These pin what the OLD reader gave, so this file must
// keep passing when the caption reader in packages/core changes.

const LIST =
  'Ingredients:\n1 cup red lentils\n1 onion, chopped\n2 tsp cumin\n\nMethod:\n1. Fry it.';

describe('oldCaptionTitle', () => {
  it.each([
    ['the first line', `Weeknight dal\n\n${LIST}`, 'Weeknight dal'],
    [
      'a question hook',
      `Would you try these lasagna potato boats?\n\n${LIST}`,
      'Would you try these lasagna potato boats?',
    ],
    [
      'a call to action',
      `RECIPE BELOW, be sure to follow\nLentil dal\n\n${LIST}`,
      'RECIPE BELOW, be sure to follow',
    ],
    [
      'a nutrition tail',
      `Lentil bake 402 Calories 40g Protein\n\n${LIST}`,
      'Lentil bake 402 Calories 40g Protein',
    ],
    [
      'hashtags and mentions are dropped',
      `Weeknight dal #dinner @someone\n\n${LIST}`,
      'Weeknight dal',
    ],
    ['a trailing colon is dropped', `Weeknight dal:\n\n${LIST}`, 'Weeknight dal'],
    [
      'a long first line is cut at its first sentence',
      `Sunday lentil dal that the whole family loves every single week. Save it for later.\n\n${LIST}`,
      'Sunday lentil dal that the whole family loves every single week.',
    ],
    [
      'a line before the list when the first is noise',
      `#dinner\nLentil dal\n\n${LIST}`,
      'Lentil dal',
    ],
    ['no intro lines', LIST, 'Recipe from Instagram'],
    [
      'a run of ingredients with no heading',
      'Pantry dal\n1 cup red lentils\n1 onion, chopped\n2 tsp cumin\nFry it all.',
      'Pantry dal',
    ],
  ])('%s', (_name, caption, expected) => {
    expect(oldCaptionTitle(caption)).toBe(expected);
  });

  it.each([
    ['a caption with no recipe', 'Lovely walk today #sunday'],
    ['a mention of a recipe with no list', 'Recipe in my bio, go and look'],
    ['two ingredient lines with no heading', 'Dal\n1 cup red lentils\n1 onion'],
  ])('is null for %s', (_name, caption) => {
    expect(oldCaptionTitle(caption)).toBeNull();
  });
});
