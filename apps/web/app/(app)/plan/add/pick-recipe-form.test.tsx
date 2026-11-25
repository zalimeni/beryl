import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const recipes = [{ id: 'r-1', title: 'Test recipe' }];

describe('PickRecipeForm', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.doMock('../actions', () => ({ pickRecipeAction: vi.fn(), logCookedAction: vi.fn() }));
  });

  async function render(props: {
    swapId?: string | null;
    mealId?: string | null;
    recipes?: readonly { id: string; title: string }[];
    suggestions?: readonly { id: string; title: string }[];
    searched?: boolean;
    slot?: 'weeknight_meal' | 'prep_session' | 'leftovers';
    query?: string;
    leftoversOnly?: boolean;
  }) {
    const { PickRecipeForm } = await import('./pick-recipe-form');
    return renderToStaticMarkup(
      <PickRecipeForm
        day="2026-11-20"
        swapId={props.swapId ?? null}
        mealId={props.mealId ?? null}
        logging={false}
        currentRecipeId={null}
        recipes={props.recipes ?? recipes}
        hasMore={false}
        searched={props.searched ?? false}
        suggestions={props.suggestions ?? []}
        slot={props.slot}
        query={props.query}
        leftoversOnly={props.leftoversOnly}
      />,
    );
  }

  it('asks for the kind of meal when adding a meal', async () => {
    const markup = await render({});
    expect(markup).toContain('Kind of meal');
    expect(markup).not.toContain('name="meal"');
  });

  it.each([
    ['a side or dessert', { mealId: 'main-1' }, 'name="meal" value="main-1"'],
    ['a swap', { swapId: 'entry-1' }, 'name="swap" value="entry-1"'],
  ])('sends the meal and skips the kind for %s', async (_name, props, field) => {
    const markup = await render(props);
    expect(markup).toContain(field);
    expect(markup).not.toContain('Kind of meal');
    expect(markup).toContain('value="r-1"');
  });

  it.each([
    ['Prep session', 'About prep sessions', 'does not link a prep session'],
    ['Leftovers', 'About leftovers', 'does not link leftovers'],
  ])('explains %s with an info button', async (label, button, rule) => {
    const markup = await render({});
    expect(markup).toContain(label);
    expect(markup).toContain(`aria-label="${button}"`);
    expect(markup).toContain(rule);
  });

  it('has no info button for a weeknight meal', async () => {
    const markup = await render({});
    expect(markup.split('class="info-help"')).toHaveLength(3);
  });

  describe('suggestions and the full list', () => {
    const a = { id: 'r-a', title: 'Apple pie' };
    const b = { id: 'r-b', title: 'Beef stew' };
    const c = { id: 'r-c', title: 'Carrot soup' };
    const headings = (markup: string) =>
      [...markup.matchAll(/<h2[^>]*>(.*?)<\/h2>/g)].map((match) => match[1]);
    const count = (markup: string, title: string) => markup.split(`>${title}<`).length - 1;

    it.each([
      [
        'suggestions and a longer list',
        { suggestions: [a], recipes: [a, b, c] },
        ['Suggestions', 'All recipes'],
      ],
      ['no suggestions', { suggestions: [], recipes: [a, b] }, ['All recipes']],
      ['every recipe suggested', { suggestions: [a, b], recipes: [a, b] }, ['Suggestions']],
      ['a search', { suggestions: [], recipes: [a], searched: true }, ['Search results']],
    ])('headings for %s', async (_name, props, expected) => {
      expect(headings(await render(props))).toEqual(expected);
    });

    it('gives the full list its own section after Suggestions', async () => {
      const markup = await render({ suggestions: [a], recipes: [a, b, c] });
      expect(markup).toContain('<section aria-labelledby="plan-all-recipes">');
      expect(markup.indexOf('id="plan-suggestions"')).toBeLessThan(
        markup.indexOf('id="plan-all-recipes"'),
      );
    });

    it.each([
      ['one suggestion', [a], [a, b, c]],
      ['two suggestions', [a, c], [a, b, c]],
      ['none', [], [a, b, c]],
    ])('shows no recipe twice with %s', async (_name, suggestions, list) => {
      const markup = await render({ suggestions, recipes: list });
      for (const recipe of list) expect(count(markup, recipe.title)).toBe(1);
    });

    it('shows the empty panel only when there is nothing at all', async () => {
      expect(await render({ suggestions: [], recipes: [] })).toContain(
        'No recipes in the book yet.',
      );
      expect(await render({ suggestions: [a], recipes: [a] })).not.toContain('No recipes');
    });
  });

  describe('kind of meal (#350)', () => {
    it.each([
      ['Weeknight meal', 'weeknight_meal'],
      ['Prep session', 'prep_session'],
      ['Leftovers', 'leftovers'],
    ])('links %s so the list can follow the kind', async (label, slot) => {
      const markup = await render({ query: 'soup' });
      expect(markup).toContain(`href="/plan/add?on=2026-11-20&amp;slot=${slot}&amp;q=soup"`);
      expect(markup).toContain(`${label}</a>`);
    });

    it.each([
      ['weeknight_meal', 'Weeknight meal'],
      ['leftovers', 'Leftovers'],
    ] as const)('marks %s as the chosen kind and sends it', async (slot, label) => {
      const markup = await render({ slot });
      expect(markup).toContain(`name="slot" value="${slot}"`);
      expect(markup).toContain(`aria-current="true">${label}</a>`);
      expect(markup.split('aria-current').length - 1).toBe(1);
    });

    it('lists only food that will exist for Leftovers, with a way to show all', async () => {
      const markup = await render({ slot: 'leftovers', leftoversOnly: true });
      expect(markup).toContain('Planned or cooked lately');
      expect(markup).toContain('slot=leftovers&amp;all=1');
      expect(markup).toContain('Show all recipes');
    });

    it.each([
      ['no search', false, 'Nothing planned earlier this week or cooked in the last seven days.'],
      ['a search', true, 'No planned or cooked recipes match that search.'],
    ])('says so plainly when the set is empty with %s', async (_name, searched, line) => {
      const markup = await render({
        slot: 'leftovers',
        leftoversOnly: true,
        recipes: [],
        searched,
      });
      expect(markup).toContain(line);
      expect(markup).toContain('Show all recipes');
      expect(markup).not.toContain('No recipes in the book yet.');
    });
  });
});
