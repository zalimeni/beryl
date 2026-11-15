import { describe, expect, it } from 'vitest';
import { canManageRecipes } from './access';

describe('canManageRecipes', () => {
  it.each([
    ['admin', true],
    ['editor', true],
    ['groceries', false],
  ] as const)('%s: %s', (role, expected) => {
    expect(canManageRecipes(role)).toBe(expected);
  });
});
