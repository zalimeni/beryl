import { describe, expect, it } from 'vitest';
import { carryOnText, describeFailReason } from './messages';
import type { FailReason } from './run';

describe('describeFailReason', () => {
  it.each<[FailReason, string]>([
    ['http-404', 'Instagram answered with an error (404).'],
    ['login-wall', 'Instagram asked for a sign-in, so the caption could not be read.'],
    [
      'recipe-not-parsed',
      'The caption mentions a recipe, but we found no ingredient list or recipe link. Import the blog link by hand with "Add from a link".',
    ],
    [
      'several-links',
      'The caption has more than one link, so we could not tell which holds the recipe. Import the blog link by hand with "Add from a link".',
    ],
  ])('%s', (reason, text) => {
    expect(describeFailReason(reason)).toBe(text);
  });
});

describe('carryOnText', () => {
  it('names the next post, counted from one', () => {
    expect(carryOnText(50, 120)).toBe(
      'We stopped at post 50 of 120. Choose the file again and press Import posts to carry on from post 51.',
    );
  });
});
