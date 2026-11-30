import { describe, expect, it } from 'vitest';
import type { RecipeCourse } from '@beryl/core';
import { mainsOnly, onlyMains, pickDetail } from './picker-rows';

describe('mainsOnly', () => {
  const base = { addingMeal: true, slot: 'weeknight_meal', searched: false, allCourses: false };
  it.each([
    ['a weeknight meal', {}, true],
    ['a prep session', { slot: 'prep_session' }, true],
    ['leftovers', { slot: 'leftovers' }, false],
    ['frozen', { slot: 'frozen' }, false],
    ['a search', { searched: true }, false],
    ['show all courses', { allCourses: true }, false],
    ['a swap, side, or log', { addingMeal: false }, false],
  ] as const)('%s: %s', (_name, patch, expected) => {
    expect(mainsOnly({ ...base, ...patch } as Parameters<typeof mainsOnly>[0])).toBe(expected);
  });
});

describe('onlyMains', () => {
  it('keeps mains in order and drops other courses and no course', () => {
    const rows: { id: string; courses: RecipeCourse[] }[] = [
      { id: 'a', courses: ['dessert'] },
      { id: 'b', courses: ['main'] },
      { id: 'c', courses: [] },
      { id: 'd', courses: ['side', 'main'] },
      { id: 'e', courses: ['breakfast'] },
    ];
    expect(onlyMains(rows).map((r) => r.id)).toEqual(['b', 'd']);
  });
});

describe('pickDetail', () => {
  it.each([
    [['main'], 15, 30, 'Main · 45 min'],
    [['main'], 30, null, 'Main · 30 min'],
    [['dessert'], null, 60, 'Dessert · 1 h'],
    [['side', 'main'], 20, 40, 'Side, Main · 1 h'],
    [[], 10, null, 'No course · 10 min'],
    [['breakfast'], null, null, 'Breakfast'],
  ] as const)('%j, %s, %s gives %s', (courses, active, unattended, expected) => {
    expect(pickDetail(courses as readonly RecipeCourse[], active, unattended)).toBe(expected);
  });
});
