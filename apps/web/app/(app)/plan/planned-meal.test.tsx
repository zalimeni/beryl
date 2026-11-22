import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlanEntry } from '../../../lib/plan/queries';

const entry = (over: Partial<PlanEntry>): PlanEntry => ({
  id: 'main-1',
  plannedOn: '2026-11-18',
  slot: 'weeknight_meal',
  recipeId: 'recipe-main',
  recipeTitle: 'Test main',
  courses: ['main'],
  mealId: null,
  cookedId: null,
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
    }));
  });

  async function render(main: PlanEntry, extras: PlanEntry[] = [], isPast = false) {
    const { PlannedMeal } = await import('./planned-meal');
    return renderToStaticMarkup(<PlannedMeal meal={{ main, extras }} isPast={isPast} />);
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

  it('gives an extra a remove button and no cooked button of its own', async () => {
    const markup = await render(entry({}), [side]);
    expect(markup).toContain('name="entry_id" value="side-1"');
    // The only Cooked button is the main's.
    expect(markup.match(/>Cooked<span/g)).toHaveLength(1);
  });

  it.each([
    ['a meal cooked', { cookedId: 'c-1' }, 'Undo cooked'],
    ['a past meal not cooked', {}, 'Not cooked'],
  ] as const)('shows %s', async (name, over, text) => {
    const markup = await render(entry(over), [], name === 'a past meal not cooked');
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
});
