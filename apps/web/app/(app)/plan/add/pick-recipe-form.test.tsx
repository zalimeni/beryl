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
    recipes?: readonly { id: string; title: string; detail?: string | null }[];
    suggestions?: readonly { id: string; title: string; detail?: string | null }[];
    courseView?: 'mains' | 'all' | null;
    searched?: boolean;
    slot?: 'weeknight_meal' | 'prep_session' | 'leftovers' | 'frozen';
    query?: string;
    leftoversOnly?: boolean;
    showNote?: boolean;
    noteSuggestions?: readonly string[];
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
        showNote={props.showNote}
        noteSuggestions={props.noteSuggestions}
        courseView={props.courseView}
      />,
    );
  }

  it('asks for the kind of meal when adding a meal', async () => {
    const markup = await render({});
    expect(markup).toContain('Kind of meal');
    expect(markup).not.toContain('name="meal"');
  });

  it.each([
    ['weeknight_meal', 'Weeknight meal'],
    ['prep_session', 'Prep session'],
  ] as const)('marks only the chosen kind (%s) as current', async (slot, label) => {
    const markup = await render({ slot });
    const current = markup.match(/aria-current="true"[^>]*>([^<]*)</g) ?? [];
    expect(current).toHaveLength(1);
    expect(current[0]).toContain(label);
  });

  it('shows course and time in one muted line, and nothing when there is no detail', async () => {
    const markup = await render({
      recipes: [
        { id: 'r-1', title: 'Chilli', detail: 'Main · 45 min' },
        { id: 'r-2', title: 'Plain' },
      ],
    });
    expect(markup).toContain('plan-pick-detail">Main · 45 min<');
    expect(markup.match(/plan-pick-detail/g)).toHaveLength(1);
  });

  it.each([
    ['mains', true, 'Show all courses', 'Show mains only'],
    ['all', false, 'Show mains only', 'Show all courses'],
  ] as const)('with the %s view the link is the other way', async (view, _m, present, absent) => {
    const markup = await render({ courseView: view });
    expect(markup).toContain(present);
    expect(markup).not.toContain(absent);
  });

  it('has no course link for other lists', async () => {
    const markup = await render({ courseView: null });
    expect(markup).not.toContain('Show all courses');
    expect(markup).not.toContain('Show mains only');
  });

  it('keeps the courses in the all-courses link', async () => {
    const markup = await render({ courseView: 'mains', query: '' });
    expect(markup).toContain('courses=all');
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
    ['Frozen', 'About frozen meals', 'does not link a frozen meal'],
  ])('explains %s with an info button', async (label, button, rule) => {
    const markup = await render({});
    expect(markup).toContain(label);
    expect(markup).toContain(`aria-label="${button}"`);
    expect(markup).toContain(rule);
  });

  it('has no info button for a weeknight meal', async () => {
    const markup = await render({});
    expect(markup.split('class="info-help"')).toHaveLength(4);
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
      ['Frozen', 'frozen'],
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

  describe('notes with no recipe (#351)', () => {
    const noteForm = 'id="plan-note-form"';

    it.each([
      ['weeknight_meal', 'Not cooking', true],
      ['frozen', 'Not a recipe', false],
      ['leftovers', 'Not cooked at home', false],
    ] as const)('%s has a %s section', async (slot, heading, hasDayOff) => {
      const markup = await render({ slot, showNote: true });
      expect(markup).toContain(`>${heading}</h2>`);
      expect(markup).toContain(noteForm);
      expect(markup).toContain('name="note"');
      expect(markup.includes('name="day_off"')).toBe(hasDayOff);
    });

    it.each([
      ['a prep session', { slot: 'prep_session' as const, showNote: false }],
      ['a swap or a side', { swapId: 'e-1', showNote: false }],
    ])('has no note controls for %s', async (_name, props) => {
      const markup = await render(props);
      expect(markup).not.toContain(noteForm);
      expect(markup).not.toContain('name="note"');
      expect(markup).not.toContain('name="day_off"');
    });

    it('ties the text field and buttons to their own form, so Enter never picks a recipe', async () => {
      const markup = await render({ showNote: true });
      expect(markup.match(/form="plan-note-form"/g)!.length).toBeGreaterThanOrEqual(3);
      expect(markup).toContain('>Day off</button>');
    });

    it.each([
      ['earlier notes', ['Order in pizza', 'Dinner at Allison'], true],
      ['none', [], false],
    ])('offers %s in a datalist: %s', async (_name, noteSuggestions, listed) => {
      const markup = await render({ showNote: true, noteSuggestions });
      expect(markup.includes('<datalist id="plan-note-options">')).toBe(listed);
      expect(markup.includes('list="plan-note-options"')).toBe(listed);
      for (const note of noteSuggestions)
        expect(markup).toContain(`<option value="${note}"></option>`);
    });

    it('escapes an earlier note in the datalist', async () => {
      const markup = await render({ showNote: true, noteSuggestions: ['"><b>x</b>'] });
      expect(markup).not.toContain('<b>x');
      expect(markup).toContain('&quot;&gt;&lt;b&gt;x&lt;/b&gt;');
    });

    it('puts the Leftovers text box after the list', async () => {
      const markup = await render({ slot: 'leftovers', leftoversOnly: true, showNote: true });
      expect(markup.indexOf('Planned or cooked lately')).toBeLessThan(
        markup.indexOf('Leftovers of something not cooked at home'),
      );
    });

    it('offers Frozen with the full list and no suggestions section', async () => {
      const markup = await render({ slot: 'frozen', showNote: true });
      expect(markup).not.toContain('Suggestions');
      expect(markup).toContain('>Test recipe<');
    });
  });
});
