import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { emptyValues, type RecipeFormValues } from '../../../lib/recipes/validate';
import { RecipeForm } from './recipe-form';

// The form posts to a server action. Markup tests never run it.
vi.mock('./actions', () => ({ saveRecipeAction: vi.fn() }));

function render(values: Partial<RecipeFormValues> = {}) {
  return renderToStaticMarkup(
    <RecipeForm
      recipeId={null}
      initialValues={{ ...emptyValues, ...values }}
      cancelHref="/recipes"
    />,
  );
}

/** The value of every course checkbox, and whether it is ticked. */
function chips(markup: string): [string, boolean][] {
  return [...markup.matchAll(/<input[^>]*name="courses"[^>]*>/g)].map((match) => {
    const value = /value="([^"]*)"/.exec(match[0])![1]!;
    return [value, /\schecked(=|\s|\/|>)/.test(match[0])];
  });
}

describe('the course picker', () => {
  it('offers the eight courses as checkboxes in a labelled group, none ticked', () => {
    const markup = render();
    expect(markup).toMatch(/<fieldset[^>]*>\s*<legend>Course<\/legend>/);
    expect(chips(markup)).toEqual([
      ['main', false],
      ['side', false],
      ['dessert', false],
      ['breakfast', false],
      ['baking', false],
      ['snack', false],
      ['drink', false],
      ['component', false],
    ]);
    for (const label of [
      'Main',
      'Side',
      'Dessert',
      'Breakfast',
      'Baking',
      'Snack',
      'Drink',
      'Component',
    ]) {
      expect(markup).toContain(`<span class="pill pill-plain">${label}</span>`);
    }
  });

  it('ticks the courses of the recipe, more than one allowed', () => {
    const ticked = chips(render({ courses: 'main,side' }))
      .filter(([, on]) => on)
      .map(([value]) => value);
    expect(ticked).toEqual(['main', 'side']);
  });

  it('comes before the tags field and says a tag can become a course', () => {
    const markup = render();
    expect(markup.indexOf('name="courses"')).toBeLessThan(markup.indexOf('id="tags"'));
    expect(markup).toContain('is saved as a course instead');
  });
});
