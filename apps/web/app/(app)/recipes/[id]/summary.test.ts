import { describe, expect, it } from 'vitest';
import { recipeSummary } from './summary';

describe('recipeSummary', () => {
  it.each([
    [
      { courses: ['main'], active_minutes: 15, unattended_minutes: 25, status: 'keep' },
      'Main · 15 min prep · 25 min cook · Keep',
    ],
    [
      { courses: ['main', 'side'], active_minutes: 20, unattended_minutes: 180, status: 'to_try' },
      'Main / Side · 20 min prep · 3 h cook · To try',
    ],
    [
      { courses: [], active_minutes: null, unattended_minutes: 30, status: 'keep' },
      '30 min cook · Keep',
    ],
    [
      { courses: ['dessert'], active_minutes: 10, unattended_minutes: null, status: 'retired' },
      'Dessert · 10 min prep · Retired',
    ],
    [{ courses: [], active_minutes: null, unattended_minutes: null, status: 'keep' }, 'Keep'],
  ] as const)('%j reads %s', (recipe, expected) => {
    expect(recipeSummary({ ...recipe, courses: [...recipe.courses] })).toBe(expected);
  });
});
