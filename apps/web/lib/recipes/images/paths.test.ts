import { describe, expect, it } from 'vitest';
import { IMAGE_BUCKET, imagePaths, thumbPathOf } from './paths';

const ID = '00000000-0000-4000-8000-0000000000c1';
const HASH = 'a'.repeat(64);

describe('imagePaths', () => {
  it('names the page-size file and the thumbnail in the recipe folder', () => {
    expect(imagePaths(ID, HASH)).toEqual({
      main: `${ID}/${HASH}.webp`,
      thumb: `${ID}/${HASH}-thumb.webp`,
    });
  });

  it('uses a private bucket name that the migration also creates', () => {
    expect(IMAGE_BUCKET).toBe('recipe-images');
  });
});

describe('thumbPathOf', () => {
  it.each([
    [`${ID}/${HASH}.webp`, `${ID}/${HASH}-thumb.webp`],
    [`${ID}/${HASH}.jpg`, null],
    [`${ID}/${HASH}.png`, null],
  ])('%s gives %s', (main, expected) => {
    expect(thumbPathOf(main)).toBe(expected);
  });
});
