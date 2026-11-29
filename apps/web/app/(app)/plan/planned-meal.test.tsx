import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlanEntry } from '../../../lib/plan/queries';

const entry = (over: Partial<PlanEntry>): PlanEntry => ({
  id: 'main-1',
  plannedOn: '2026-11-18',
  slot: 'weeknight_meal',
  recipeId: 'recipe-main',
  recipeTitle: 'Test main',
  note: null,
  courses: ['main'],
  mealId: null,
  cookedId: null,
  batch: 1,
  ...over,
});

const side = entry({
  id: 'side-1',
  recipeId: 'recipe-side',
  recipeTitle: 'Test side',
  courses: ['side'],
  mealId: 'main-1',
});
const dessert = entry({
  id: 'dessert-1',
  recipeId: 'recipe-dessert',
  recipeTitle: 'Test dessert',
  courses: ['dessert'],
  mealId: 'main-1',
});

describe('PlannedMeal', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.doMock('./actions', () => ({
      markCookedAction: vi.fn(),
      undoCookedAction: vi.fn(),
      removeMealAction: vi.fn(),
      setBatchAction: vi.fn(),
    }));
  });

  async function render(
    main: PlanEntry,
    extras: PlanEntry[] = [],
    when: 'past' | 'today' | 'future' = 'today',
  ) {
    const { PlannedMeal } = await import('./planned-meal');
    return renderToStaticMarkup(<PlannedMeal meal={{ main, extras }} when={when} />);
  }

  it('offers a side and a dessert on a meal not yet cooked', async () => {
    const markup = await render(entry({}));
    expect(markup).toContain('Add a side');
    expect(markup).toContain('Add dessert');
    expect(markup).toContain('href="/plan/add?on=2026-11-18&amp;meal=main-1&amp;kind=side"');
    expect(markup).toContain('href="/plan/add?on=2026-11-18&amp;meal=main-1&amp;kind=dessert"');
    expect(markup).not.toContain('plan-extras');
  });

  it('lists the extras under the main with a label each', async () => {
    const markup = await render(entry({}), [side, dessert]);
    expect(markup.indexOf('Test main')).toBeLessThan(markup.indexOf('Test side'));
    expect(markup.indexOf('Test side')).toBeLessThan(markup.indexOf('Test dessert'));
    expect(markup).toContain('aria-label="With Test main"');
    expect(markup).toContain('>Side</span>');
    expect(markup).toContain('>Dessert</span>');
    expect(markup).toContain('href="/recipes/recipe-side"');
  });

  it('lets a meal not yet cooked be removed', async () => {
    expect(await render(entry({}))).toContain('Remove');
  });

  it('gives an extra a remove button in the menu and no cooked button of its own', async () => {
    const markup = await render(entry({}), [side]);
    expect(markup).toContain('name="entry_id" value="side-1"');
    expect(markup).toContain('Remove<span> Test side</span>');
    // The only Cooked button is the main's.
    expect(markup.match(/>Cooked<span/g)).toHaveLength(1);
  });

  it.each([
    ['a meal cooked', { cookedId: 'c-1' }, 'Undo cooked'],
    ['a past meal not cooked', {}, 'Not cooked'],
  ] as const)('shows %s', async (name, over, text) => {
    const markup = await render(
      entry(over),
      [],
      name === 'a past meal not cooked' ? 'past' : 'today',
    );
    expect(markup).toContain(text);
  });

  it('shows a cooked meal with cooked extras and no way to add more', async () => {
    const markup = await render(entry({ cookedId: 'c-1' }), [{ ...side, cookedId: 'c-2' }]);
    expect(markup).not.toContain('Add a side');
    expect(markup).not.toContain('Add dessert');
    // Undo cooked first: a cooked main cannot be removed.
    expect(markup).not.toContain('Remove');
    expect(markup.match(/>Cooked<\/span>/g)).toHaveLength(2);
    expect(markup).not.toContain('value="side-1"');
  });

  describe('Leftovers are never a cook (#351)', () => {
    it.each([
      ['leftovers', false],
      ['frozen', true],
      ['weeknight_meal', true],
      ['prep_session', true],
    ] as const)('%s shows a Cooked button: %s', async (slot, shown) => {
      const markup = await render(entry({ slot }), [], 'past');
      expect(markup.includes('>Cooked<span')).toBe(shown);
      expect(markup.includes('Not cooked')).toBe(shown);
      expect(markup).toContain('Swap');
      expect(markup).toContain('Remove');
    });
  });

  describe('a note with no recipe (#351)', () => {
    const note = (over: Partial<PlanEntry> = {}) =>
      entry({ id: 'note-1', recipeId: null, recipeTitle: '', note: 'Order in pizza', ...over });

    it('shows the note as text with a kind label and only Remove', async () => {
      const markup = await render(note());
      expect(markup).toContain('>Order in pizza</span>');
      expect(markup).toContain('>Not cooking</span>');
      expect(markup).toContain('Remove');
      for (const absent of ['Cooked', 'Swap', 'Add a side', 'Add dessert', 'href="/recipes']) {
        expect(markup).not.toContain(absent);
      }
    });

    it.each([
      ['Day off', 'weeknight_meal', 'Not cooking'],
      ['Takeaway curry', 'leftovers', 'Leftovers'],
      ['Soup from the freezer', 'frozen', 'Frozen'],
    ] as const)('labels %s in the %s kind as %s', async (text, slot, label) => {
      const markup = await render(note({ note: text, slot }));
      expect(markup).toContain(`>${text}</span>`);
      expect(markup).toContain(`>${label}</span>`);
    });

    it('is not marked Not cooked when the day has passed', async () => {
      const markup = await render(note(), [], 'past');
      expect(markup).not.toContain('Not cooked');
    });

    it.each([
      ['a tag', '<b>Dinner at Allison</b>', '&lt;b&gt;Dinner at Allison&lt;/b&gt;'],
      ['a script', '<script>alert(1)</script>', '&lt;script&gt;alert(1)&lt;/script&gt;'],
      ['an attribute break', '"><img src=x onerror=1>', '&quot;&gt;&lt;img src=x onerror=1&gt;'],
    ])('renders %s as text, never as HTML', async (_name, text, escaped) => {
      const markup = await render(note({ note: text }));
      expect(markup).toContain(escaped);
      expect(markup).not.toContain('<script>alert');
      expect(markup).not.toContain('<img src');
      expect(markup).not.toContain('<b>');
    });
  });
  it.each([
    [0.5, '×½'],
    [2, '×2'],
    [4, '×4'],
  ])('shows %s as the pressed chip, with no extra label', async (batch, label) => {
    const markup = await render(entry({ batch }));
    expect(markup).toMatch(new RegExp(`aria-pressed="true"[^>]*>${label}</button>`));
    expect(markup).not.toMatch(/<span class="pill/.source + `[^>]*>${label}<`);
  });

  it('keeps the batch label on a card that has no chips', async () => {
    const markup = await render(entry({ batch: 2, cookedId: 'c1' }));
    expect(markup).toContain('>×2</span>');
  });

  it('shows no label at batch 1, and offers the batch chips', async () => {
    const markup = await render(entry({}));
    expect(markup).not.toMatch(/<span[^>]*>×1</);
    expect(markup).not.toContain('Set batch');
  });

  it.each([
    ['leftovers', { slot: 'leftovers' as const }],
    ['frozen', { slot: 'frozen' as const }],
    ['a note', { recipeId: null, note: 'Day off' }],
    ['a cooked meal', { cookedId: 'c1' }],
  ])('offers no batch on %s', async (_name, over) => {
    const markup = await render(entry(over));
    expect(markup).not.toContain('aria-label="Batch ');
  });

  describe('one main button and a menu (#444)', () => {
    const mainButtons = (markup: string) => markup.match(/class="btn btn-primary"/g)?.length ?? 0;

    it.each([
      ['a recipe today', { slot: 'weeknight_meal' as const }, 'today', 1],
      ['a recipe on a past day', { slot: 'weeknight_meal' as const }, 'past', 1],
      ['a prep session today', { slot: 'prep_session' as const }, 'today', 1],
      ['a frozen meal today', { slot: 'frozen' as const }, 'today', 1],
      ['a recipe on a future day', { slot: 'weeknight_meal' as const }, 'future', 0],
      ['a frozen meal on a future day', { slot: 'frozen' as const }, 'future', 0],
      ['leftovers today', { slot: 'leftovers' as const }, 'today', 0],
      ['a cooked meal', { cookedId: 'c1' }, 'today', 0],
      ['a day off', { recipeId: null, note: 'Day off' }, 'today', 0],
      [
        'eating out',
        { recipeId: null, note: 'Eating out', slot: 'leftovers' as const },
        'today',
        0,
      ],
    ] satisfies [string, Partial<PlanEntry>, 'past' | 'today' | 'future', number][])(
      '%s has %i main button',
      async (_name, over, when, count) => {
        const markup = await render(entry(over), [], when);
        expect(mainButtons(markup)).toBe(count);
        expect(markup.includes('class="plan-main-action"')).toBe(count === 1);
      },
    );

    it('puts the ⋯ button on every card with the meal in its name', async () => {
      expect(await render(entry({}))).toContain('aria-label="More for Test main"');
      expect(await render(entry({ recipeId: null, note: 'Day off' }))).toContain(
        'aria-label="More for Day off"',
      );
    });

    it('moves Swap, Remove, Add a side and Add dessert into the menu', async () => {
      const markup = await render(entry({}));
      const menu = markup.slice(markup.indexOf('plan-menu-body'));
      for (const text of ['Swap', 'Remove', 'Add a side', 'Add dessert']) {
        expect(menu).toContain(text);
      }
      // Nothing but the title, kind, menu, main button, and chips on the card.
      expect(markup.slice(0, markup.indexOf('plan-menu-body'))).not.toContain('Swap');
      expect(markup).not.toContain('plan-meal-add');
    });

    it('moves Undo cooked into the menu of a cooked meal', async () => {
      const markup = await render(entry({ cookedId: 'c1' }));
      expect(markup.indexOf('plan-menu-body')).toBeLessThan(markup.indexOf('Undo cooked'));
    });

    it('keeps the menu and chips off the main button row', async () => {
      const markup = await render(entry({}));
      expect(markup.indexOf('plan-main-action')).toBeLessThan(markup.indexOf('plan-batch'));
    });
  });

  describe('batch chips (#444)', () => {
    it('offers the five chips, each a submit that saves its own batch', async () => {
      const markup = await render(entry({ batch: 2 }));
      for (const [value, label] of [
        ['0.5', '½'],
        ['1', '1'],
        ['2', '2'],
        ['3', '3'],
        ['4', '4'],
      ]) {
        expect(markup).toMatch(
          new RegExp(`<button type="submit" value="${value}"[^>]*name="batch">×${label}</button>`),
        );
      }
      expect(markup).toContain('name="entry_id" value="main-1"');
      expect(markup).toContain('value="2" aria-pressed="true"');
    });
  });

  describe('Leftovers name their source (#444)', () => {
    it('links to the day the meal was planned', async () => {
      const { PlannedMeal } = await import('./planned-meal');
      const markup = renderToStaticMarkup(
        <PlannedMeal
          meal={{ main: entry({ slot: 'leftovers' }), extras: [] }}
          when="today"
          leftoversOf={{ recipeTitle: 'Test main', day: '2026-11-16' }}
          leftoversHref="/plan?week=2026-11-16#day-2026-11-16"
        />,
      );
      expect(markup).toContain('Leftovers of Test main (Monday 16 November)');
      expect(markup).toContain('href="/plan?week=2026-11-16#day-2026-11-16"');
    });

    it('says nothing more when the source is not known', async () => {
      expect(await render(entry({ slot: 'leftovers' }))).not.toContain('Leftovers of');
    });
  });
});
