import { describe, expect, it } from 'vitest';
import {
  CONNECTOR_LIMITS,
  ingredientSummaries,
  shapeRecipe,
  shapeSearchRows,
  shapeWeek,
  totalMinutes,
} from './shape';

const ID = 'aaaaaaaa-0000-4000-8000-000000000001';

describe('totalMinutes', () => {
  it.each([
    [null, null, null],
    [10, null, 10],
    [null, 30, 30],
    [15, 45, 60],
  ])('%j + %j = %j', (active, unattended, total) => {
    expect(totalMinutes(active, unattended)).toBe(total);
  });
});

describe('ingredientSummaries', () => {
  it('uses catalog names, then items, without repeats, capped', () => {
    const lines = [
      { recipe_id: ID, item: 'Leeks', canonical_ingredients: { name: 'leek' } },
      { recipe_id: ID, item: 'leek', canonical_ingredients: null },
      { recipe_id: ID, item: 'Potatoes' },
      ...Array.from({ length: 20 }, (_, i) => ({ recipe_id: ID, item: `thing ${i}` })),
      { recipe_id: null, item: 'orphan' },
    ];
    const summary = ingredientSummaries(lines).get(ID) ?? '';
    expect(summary.startsWith('leek, potatoes, thing 0')).toBe(true);
    expect(summary.split(', ')).toHaveLength(CONNECTOR_LIMITS.summaryNames);
  });
});

describe('shapeSearchRows', () => {
  it('puts free text under untrusted and joins stats', () => {
    const rows = shapeSearchRows(
      [
        {
          id: ID,
          title: '  Leek\u202e soup ',
          status: 'keep',
          role: 'quick',
          tags: ['soup', 'winter'],
          courses: ['main', 'side'],
          active_minutes: 20,
          unattended_minutes: 40,
          search_text: 'never returned',
        },
        { title: 'no id' },
      ],
      [{ recipe_id: ID, item: 'leek' }],
      [{ recipe_id: ID, last_cooked_on: '2026-11-01', cook_count: 3 }],
    );
    expect(rows).toEqual([
      {
        id: ID,
        status: 'keep',
        role: 'quick',
        courses: ['main', 'side'],
        active_minutes: 20,
        total_minutes: 60,
        last_cooked_on: '2026-11-01',
        times_cooked: 3,
        untrusted: { title: 'Leek soup', tags: ['soup', 'winter'], ingredients: 'leek' },
      },
    ]);
  });
});

describe('shapeRecipe', () => {
  const recipe = {
    id: ID,
    title: 'Stew',
    status: 'to_try',
    role: 'prep',
    tags: [],
    servings: 4,
    rating: null,
    active_minutes: 30,
    unattended_minutes: 90,
    source_name: 'A site',
    source_url: 'https://example.com/stew',
    notes: 'Good.',
    steps: ['Brown the meat.', 'Simmer.'],
  };

  it('returns null without an id', () => {
    expect(shapeRecipe({}, [], [])).toBeNull();
  });

  it.each([
    ['https://example.com/x', 'https://example.com/x'],
    ['javascript:alert(1)', null],
    ['ftp://example.com/x', null],
    ['https://example.com/a b', null],
  ])('keeps the source address %j as %j', (url, expected) => {
    expect(shapeRecipe({ ...recipe, source_url: url }, [], [])?.untrusted.source_url).toBe(
      expected,
    );
  });

  it.each<[string, unknown, string[]]>([
    ['courses in order', ['main', 'dessert'], ['main', 'dessert']],
    ['no courses', [], []],
    ['no courses key', undefined, []],
    ['repeats', ['main', 'main'], ['main']],
    [
      'values that are not short lowercase words',
      ['Main', 'a b', '', 'x'.repeat(21), 'side'],
      ['side'],
    ],
    ['values that are not text', ['main', 4, null, { a: 1 }], ['main']],
    ['short lowercase words that are not courses', ['lunch', 'brunch', 'main'], ['main']],
  ])('puts %s outside untrusted', (_name, courses, expected) => {
    const detail = shapeRecipe({ ...recipe, courses }, [], []);
    expect(detail?.courses).toEqual(expected);
    expect(detail?.untrusted).not.toHaveProperty('courses');
  });

  it('caps the lines and the steps, and counts what it left out', () => {
    const lines = Array.from({ length: CONNECTOR_LIMITS.lines + 5 }, (_, i) => ({
      position: i,
      section: null,
      original_text: `line ${i} ${'x'.repeat(500)}`,
    }));
    const steps = Array.from({ length: CONNECTOR_LIMITS.steps + 3 }, () => 'y'.repeat(5000));
    const detail = shapeRecipe({ ...recipe, steps }, lines, []);
    expect(detail?.untrusted.ingredients).toHaveLength(CONNECTOR_LIMITS.lines);
    expect(detail?.ingredients_omitted).toBe(5);
    expect(detail?.untrusted.ingredients[0]?.text.length).toBeLessThanOrEqual(
      CONNECTOR_LIMITS.lineChars,
    );
    expect(JSON.stringify(detail).length).toBeLessThanOrEqual(CONNECTOR_LIMITS.recipeChars);
    expect((detail?.untrusted.steps.length ?? 0) + (detail?.steps_omitted ?? 0)).toBe(
      CONNECTOR_LIMITS.steps + 3,
    );
  });
});

describe('shapeWeek', () => {
  const days = ['2026-11-16', '2026-11-17'];

  it('groups planned and unplanned meals by day', () => {
    const week = shapeWeek(
      days,
      [
        {
          planned_on: '2026-11-16',
          slot: 'weeknight_meal',
          recipe_id: ID,
          recipes: { title: 'Stew' },
          cooked_meals: { cooked_on: '2026-11-16' },
        },
        { planned_on: '2026-12-01', slot: 'leftovers', recipe_id: ID, recipes: { title: 'x' } },
      ],
      [{ cooked_on: '2026-11-17', recipe_id: ID, recipes: { title: 'Toast' } }],
    );
    expect(week).toEqual({
      omitted: 0,
      days: [
        {
          date: '2026-11-16',
          planned: [
            {
              recipe_id: ID,
              slot: 'weeknight_meal',
              cooked_on: '2026-11-16',
              untrusted: { title: 'Stew' },
            },
          ],
          cooked_unplanned: [],
        },
        {
          date: '2026-11-17',
          planned: [],
          cooked_unplanned: [
            { recipe_id: ID, slot: null, cooked_on: '2026-11-17', untrusted: { title: 'Toast' } },
          ],
        },
      ],
    });
  });

  it('counts meals past the cap', () => {
    const many = Array.from({ length: CONNECTOR_LIMITS.weekMeals + 2 }, () => ({
      planned_on: '2026-11-16',
      recipes: { title: 'x' },
    }));
    expect(shapeWeek(days, many, []).omitted).toBe(2);
  });
});
