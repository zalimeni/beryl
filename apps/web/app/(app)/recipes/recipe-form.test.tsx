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

describe('the picture address from an import', () => {
  const field = (markup: string) => /<input[^>]*name="image_source_url"[^>]*>/.exec(markup)?.[0];
  const form = (props: { recipeId: string | null; imageUrl?: string | null }) =>
    renderToStaticMarkup(
      <RecipeForm
        recipeId={props.recipeId}
        initialValues={emptyValues}
        cancelHref="/recipes"
        imageUrl={props.imageUrl}
      />,
    );

  it('is carried as a hidden field on a new recipe', () => {
    const input = field(form({ recipeId: null, imageUrl: 'https://cdn.example/pie.jpg' }));
    expect(input).toContain('type="hidden"');
    expect(input).toContain('value="https://cdn.example/pie.jpg"');
  });

  it.each([
    ['there is no address', { recipeId: null, imageUrl: null }],
    ['the form has no address prop', { recipeId: null }],
    ['an existing recipe is edited', { recipeId: 'r1', imageUrl: 'https://cdn.example/pie.jpg' }],
  ])('is not sent when %s', (_name, props) => {
    expect(field(form(props))).toBeUndefined();
  });

  it('escapes the address, so a hostile value cannot break out of the attribute', () => {
    const markup = form({ recipeId: null, imageUrl: 'https://a.example/"><script>x</script>' });
    expect(markup).not.toContain('<script>x');
  });
});
