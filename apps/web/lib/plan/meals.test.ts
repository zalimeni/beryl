import { describe, expect, it } from 'vitest';
import { courseForKind, extraLabel, groupMeals, isExtraKind, orderByCourse } from './meals';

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
