import { PAPRIKA_LIMITS } from '@beryl/core';
import { describe, expect, it } from 'vitest';
import { LIMITS as EDITOR } from '../recipes/validate';
import {
  BATCH_CHARS,
  BATCH_RECIPES,
  PAPRIKA_FILE_LIMITS,
  SERVER_BATCH_RECIPES_MAX,
} from './limits';

describe('limits', () => {
  it('match the editor, so an imported recipe is never refused for length', () => {
    expect(PAPRIKA_LIMITS.notes).toBe(EDITOR.notes);
    expect(PAPRIKA_LIMITS.ingredientsChars).toBe(EDITOR.ingredientsText);
    expect(PAPRIKA_LIMITS.stepsChars).toBe(EDITOR.stepsText);
  });

  it('keep a batch under a one megabyte request, at three bytes a character', () => {
    expect(BATCH_CHARS * 3).toBeLessThan(1024 * 1024);
    expect(BATCH_RECIPES).toBeLessThanOrEqual(SERVER_BATCH_RECIPES_MAX);
  });

  it('keep one recipe inside a batch on its own', () => {
    const raw = Object.values(PAPRIKA_LIMITS)
      .slice(0, 4)
      .reduce((a, b) => a + b, 0);
    expect(raw * 3).toBeLessThan(1024 * 1024);
  });

  it('document the numbers the docs state', () => {
    expect(PAPRIKA_FILE_LIMITS.recipes).toBe(5000);
    expect(PAPRIKA_FILE_LIMITS.ratio).toBe(100);
  });
});
