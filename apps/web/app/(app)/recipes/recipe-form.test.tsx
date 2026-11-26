import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { emptyValues, type RecipeFormValues } from '../../../lib/recipes/validate';
import { RecipeForm } from './recipe-form';

// The form posts to a server action. Markup tests never run it.
vi.mock('./actions', () => ({ saveRecipeAction: vi.fn() }));
vi.mock('../corrections/sheet-actions', () => ({
  searchIngredientsAction: vi.fn(),
  sheetHintsAction: vi.fn(),
}));

vi.mock('./source-actions', () => ({ loadSourceDataAction: vi.fn() }));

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

describe('the source data from an import', () => {
  const field = (markup: string) => /<input[^>]*name="source_data"[^>]*>/.exec(markup)?.[0];
  const form = (recipeId: string | null, sourceData?: string | null) =>
    renderToStaticMarkup(
      <RecipeForm
        recipeId={recipeId}
        initialValues={emptyValues}
        cancelHref="/recipes"
        sourceData={sourceData}
      />,
    );

  it('is carried as a hidden field on a new recipe', () => {
    const input = field(form(null, '# Soup'));
    expect(input).toContain('type="hidden"');
    expect(input).toContain('value="# Soup"');
  });

  it.each<[string, string | null, string | null | undefined]>([
    ['there is none', null, null],
    ['it is empty', null, ''],
    ['the form has no such prop', null, undefined],
    ['an existing recipe is edited', 'r1', '# Soup'],
  ])('is not sent when %s', (_name, recipeId, sourceData) => {
    expect(field(form(recipeId, sourceData))).toBeUndefined();
  });

  it('escapes the text, so hostile markup cannot break out of the attribute', () => {
    expect(form(null, '"><script>x</script>')).not.toContain('<script>x');
  });
});

describe('the buy-as control (#304)', () => {
  const garlic = JSON.stringify([['1 head garlic', 1, 'pantry']]);

  it('is collapsed, with no kind chosen, and never open by itself', () => {
    const markup = render({ ingredients: '1 head garlic\n2 onions' });
    expect(markup).toMatch(/<details>\s*<summary>How you buy it<\/summary>/);
    expect(markup).not.toMatch(/<details[^>]*\sopen/);
    expect(markup).toContain('<input type="hidden" name="buyAs" value=""/>');
    expect(markup).not.toContain('(1 set)');
  });

  it('offers the catalog default first, then the three kinds, for each line', () => {
    const markup = render({ ingredients: '1 head garlic\n2 onions' });
    const selects = markup.match(/<select id="buy-as-\d+"[\s\S]*?<\/select>/g)!;
    expect(selects).toHaveLength(2);
    const labels = [...selects[0]!.matchAll(/<option value="([^"]*)"[^>]*>([^<]*)</g)].map(
      (m) => m[1],
    );
    expect(labels).toEqual(['', 'pantry', 'whole', 'measured']);
    expect(selects[0]).toContain('Catalog default');
  });

  it('shows a marker and names the line while collapsed when a line has a kind', () => {
    const markup = render({ ingredients: '1 head garlic\n2 onions', buyAs: garlic });
    expect(markup).toContain('How you buy it (1 set)');
    expect(markup).toContain('1 head garlic: Pantry');
    expect(markup).toMatch(/<option value="pantry" selected/);
    expect(markup).toContain(`name="buyAs" value="${garlic.replaceAll('"', '&quot;')}"`);
  });

  it('drops a kind whose line is no longer in the text', () => {
    const markup = render({ ingredients: '2 onions', buyAs: garlic });
    expect(markup).toContain('<input type="hidden" name="buyAs" value=""/>');
    expect(markup).not.toContain('(1 set)');
  });
});

describe('RecipeForm fix a line', () => {
  it('lists the ingredient lines with a Fix button each', () => {
    const markup = render({ ingredients: 'Sauce:\n2 tbsp olive oil\n1 onion' });
    expect(markup).toContain('Fix a line');
    expect(markup).toContain('aria-label="Fix line: 2 tbsp olive oil"');
    expect(markup).not.toContain('aria-label="Fix line: Sauce:"');
  });
});
