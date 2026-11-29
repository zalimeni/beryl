import { describe, expect, it } from 'vitest';
import { success, successWithShare } from './forms';

describe('successWithShare', () => {
  it('adds the recipe to offer sharing for', () => {
    expect(successWithShare('Done.', 'r1')).toEqual({
      status: 'success',
      message: 'Done.',
      shareRecipeId: 'r1',
    });
  });

  it('is a plain success when there is nothing to share', () => {
    expect(successWithShare('Done.', undefined)).toEqual(success('Done.'));
  });
});
