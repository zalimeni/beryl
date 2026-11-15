import { describe, expect, it } from 'vitest';
import { startsNavigation, type PressEvent } from './press';

const plain: PressEvent = {
  button: 0,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
};

describe('startsNavigation', () => {
  it('is true for a plain press on another page', () => {
    expect(startsNavigation(plain, '/recipes', '/plan')).toBe(true);
  });

  it('is true from a page inside another section', () => {
    expect(startsNavigation(plain, '/recipes', '/settings/appearance')).toBe(true);
  });

  it('is true from a page inside the same section, which goes back to its tab', () => {
    expect(startsNavigation(plain, '/recipes', '/recipes/abc')).toBe(true);
  });

  it('is false for the page already shown', () => {
    expect(startsNavigation(plain, '/recipes', '/recipes')).toBe(false);
  });

  it.each([
    ['meta', { metaKey: true }],
    ['control', { ctrlKey: true }],
    ['shift', { shiftKey: true }],
    ['alt', { altKey: true }],
  ] as const)('is false with the %s key held, which opens a new window or tab', (_name, keys) => {
    expect(startsNavigation({ ...plain, ...keys }, '/recipes', '/plan')).toBe(false);
  });

  it.each([1, 2])('is false for mouse button %i', (button) => {
    expect(startsNavigation({ ...plain, button }, '/recipes', '/plan')).toBe(false);
  });
});
