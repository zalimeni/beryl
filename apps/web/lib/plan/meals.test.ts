import { describe, expect, it } from 'vitest';
import {
  addExtraRefusal,
  batchRefusal,
  canBeCooked,
  canHaveBatch,
  isCountedMeal,
  courseForKind,
  extraLabel,
  extraRank,
  groupMeals,
  isExtraKind,
  orderByCourse,
  removeRefusal,
} from './meals';

const row = (id: string, mealId: string | null = null) => ({ id, mealId });

describe('groupMeals', () => {
  it.each([
    ['no rows', [], []],
    ['a main alone', [row('a')], [{ main: 'a', extras: [] }]],
    [
      'a main with extras',
      [row('a'), row('x', 'a'), row('y', 'a')],
      [{ main: 'a', extras: ['x', 'y'] }],
    ],
    ['extras listed before their main', [row('x', 'a'), row('a')], [{ main: 'a', extras: ['x'] }]],
    [
      'two meals keep their order',
      [row('b'), row('a'), row('x', 'a')],
      [
        { main: 'b', extras: [] },
        { main: 'a', extras: ['x'] },
      ],
    ],
    ['an extra with no main in the list', [row('x', 'gone')], []],
  ])('%s', (_name, rows, expected) => {
    expect(
      groupMeals(rows).map((m) => ({ main: m.main.id, extras: m.extras.map((e) => e.id) })),
    ).toEqual(expected);
  });
});

describe('orderByCourse', () => {
  const recipes = [
    { id: 'no-course-1', courses: [] },
    { id: 'dessert', courses: ['dessert' as const] },
    { id: 'main-side', courses: ['main' as const, 'side' as const] },
    { id: 'drink', courses: ['drink' as const] },
    { id: 'side', courses: ['side' as const] },
    { id: 'no-course-2', courses: [] },
  ];

  it.each([
    ['main', ['main-side', 'no-course-1', 'no-course-2', 'dessert', 'drink', 'side']],
    ['side', ['main-side', 'side', 'no-course-1', 'no-course-2', 'dessert', 'drink']],
    ['dessert', ['dessert', 'no-course-1', 'no-course-2', 'main-side', 'drink', 'side']],
  ] as const)('for %s', (course, expected) => {
    expect(orderByCourse(recipes, course).map((r) => r.id)).toEqual(expected);
  });

  it('does not change its input', () => {
    const before = recipes.map((r) => r.id);
    orderByCourse(recipes, 'side');
    expect(recipes.map((r) => r.id)).toEqual(before);
  });
});

describe('extras', () => {
  it.each([
    ['side', true],
    ['dessert', true],
    ['main', false],
    ['', false],
    [null, false],
  ])('isExtraKind(%j) is %s', (value, expected) => {
    expect(isExtraKind(value)).toBe(expected);
  });

  it.each([
    [['side'], 'Side'],
    [['dessert'], 'Dessert'],
    [['side', 'dessert'], 'Dessert'],
    [['main', 'side'], 'Side'],
    [['snack'], null],
    [[], null],
  ] as const)('extraLabel(%j) is %s', (courses, expected) => {
    expect(extraLabel(courses)).toBe(expected);
  });

  it('courseForKind names the course', () => {
    expect(courseForKind('side')).toBe('side');
  });
});

describe('extraRank', () => {
  it.each([
    [['side'], 0],
    [['dessert'], 1],
    [['side', 'dessert'], 0],
    [['snack'], 2],
    [[], 2],
  ] as const)('%j ranks %s', (courses, expected) => {
    expect(extraRank(courses)).toBe(expected);
  });
});

describe('refusals', () => {
  it.each([
    ['not cooked', { cookedId: null }, null],
    ['cooked', { cookedId: 'c1' }, 'Undo cooked first.'],
  ])('removing a recipe that is %s', (_name, entry, expected) => {
    expect(removeRefusal(entry)).toBe(expected);
  });

  it.each([
    ['a main not cooked', { mealId: null, cookedId: null, recipeId: 'r' }, null],
    ['a cooked main', { mealId: null, cookedId: 'c1', recipeId: 'r' }, 'Undo cooked first.'],
    [
      'an extra',
      { mealId: 'm', cookedId: null, recipeId: 'r' },
      expect.stringContaining('no longer'),
    ],
    [
      'a note',
      { mealId: null, cookedId: null, recipeId: null },
      expect.stringContaining('not a note'),
    ],
    ['a missing meal', null, expect.stringContaining('no longer')],
  ])('adding an extra to %s', (_name, main, expected) => {
    expect(addExtraRefusal(main)).toEqual(expected);
  });
});

describe('isCountedMeal', () => {
  it.each([
    ['a weeknight recipe main', { mealId: null, recipeId: 'r', slot: 'weeknight_meal' }, true],
    ['a prep session', { mealId: null, recipeId: 'r', slot: 'prep_session' }, true],
    ['a frozen recipe', { mealId: null, recipeId: 'r', slot: 'frozen' }, true],
    ['a leftovers recipe', { mealId: null, recipeId: 'r', slot: 'leftovers' }, false],
    ['an extra', { mealId: 'm', recipeId: 'r', slot: 'weeknight_meal' }, false],
    ['a weeknight note', { mealId: null, recipeId: null, slot: 'weeknight_meal' }, false],
    ['a frozen note', { mealId: null, recipeId: null, slot: 'frozen' }, false],
    ['a leftovers note', { mealId: null, recipeId: null, slot: 'leftovers' }, false],
  ])('%s is counted: %s', (_name, entry, expected) => {
    expect(isCountedMeal(entry)).toBe(expected);
  });
});

describe('canBeCooked', () => {
  it.each([
    ['a weeknight recipe', { recipeId: 'r', slot: 'weeknight_meal' }, true],
    ['a prep session', { recipeId: 'r', slot: 'prep_session' }, true],
    ['a frozen recipe', { recipeId: 'r', slot: 'frozen' }, true],
    ['a leftovers recipe', { recipeId: 'r', slot: 'leftovers' }, false],
    ['a note', { recipeId: null, slot: 'frozen' }, false],
  ])('%s: %s', (_name, entry, expected) => {
    expect(canBeCooked(entry)).toBe(expected);
  });
});

describe('batchRefusal', () => {
  const base = { recipeId: 'r', mealId: null, slot: 'weeknight_meal', cookedId: null };
  it.each([
    ['a note', { ...base, recipeId: null }, 'A note has no batch.'],
    ['an extra', { ...base, mealId: 'm' }, 'A side or dessert takes the batch of its meal.'],
    ['leftovers', { ...base, slot: 'leftovers' }, 'Leftovers and frozen meals have no batch.'],
    ['frozen', { ...base, slot: 'frozen' }, 'Leftovers and frozen meals have no batch.'],
    [
      'cooked',
      { ...base, cookedId: 'c' },
      'That meal is already cooked. Undo cooked to change it.',
    ],
    ['a weeknight meal', base, null],
  ])('%s', (_name, entry, expected) => {
    expect(batchRefusal(entry)).toBe(expected);
  });
});

describe('canHaveBatch', () => {
  const base = { recipeId: 'r', mealId: null, slot: 'weeknight_meal', cookedId: null };
  it.each([
    ['a weeknight meal', base, true],
    ['a prep session', { ...base, slot: 'prep_session' }, true],
    ['leftovers', { ...base, slot: 'leftovers' }, false],
    ['frozen', { ...base, slot: 'frozen' }, false],
    ['a note', { ...base, recipeId: null }, false],
    ['an extra', { ...base, mealId: 'm' }, false],
    ['a cooked meal', { ...base, cookedId: 'c' }, false],
  ])('%s: %s', (_name, entry, expected) => {
    expect(canHaveBatch(entry)).toBe(expected);
  });
});
