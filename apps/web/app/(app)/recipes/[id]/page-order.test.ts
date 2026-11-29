import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const page = readFileSync(join(__dirname, 'page.tsx'), 'utf8');

// Layout A (#441): ingredients first on a phone. The order in the page source
// is the order on the screen, and the action bar is last, so it rests below
// the last content and never covers it.
describe('recipe page order', () => {
  it.each([
    ['the title', '<Page title={recipe.title}'],
    ['the summary line', '<p className="recipe-summary">'],
    ['the batch chips', '<BatchChips />'],
    ['the Ingredients heading', 'id="ingredients-heading"'],
    ['the Steps heading', 'id="steps-heading"'],
    ['the status picker', '<QuickActions'],
    ['the tags', 'aria-label="Tags"'],
    ['the source', '<dt>Source</dt>'],
    ['the notes', 'id="notes-heading"'],
    ['the picture', '<RecipePicture'],
    ['the action bar', '<RecipeActionBar'],
  ])('%s', (_label, needle) => {
    expect(page).toContain(needle);
  });

  it('lists the sections from the top down', () => {
    const order = [
      '<Page title={recipe.title}',
      'className="recipe-summary"',
      '<BatchChips />',
      'id="ingredients-heading"',
      'id="steps-heading"',
      '<QuickActions',
      'aria-label="Tags"',
      '<dt>Source</dt>',
      'id="notes-heading"',
      '<RecipePicture',
      '<RecipeActionBar',
    ].map((needle) => page.indexOf(needle));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('no longer puts Status, Cooked today or Add to groceries above the ingredients', () => {
    const ingredients = page.indexOf('id="ingredients-heading"');
    for (const needle of ['<QuickActions', '<CookedToday', '<AddToGroceriesLink', '<StatusPill']) {
      const at = page.indexOf(needle);
      expect(at === -1 || at > ingredients).toBe(true);
    }
  });
});
