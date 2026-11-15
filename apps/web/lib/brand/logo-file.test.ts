import { describe, expect, it } from 'vitest';
import { logoSrc } from './logo-file';

describe('logoSrc', () => {
  it.each([
    ['no file', [], ''],
    ['an SVG', ['logo.svg'], '/logo.svg'],
    ['a PNG', ['logo.png'], '/logo.png'],
    ['both, which prefers the SVG', ['logo.png', 'logo.svg'], '/logo.svg'],
    ['other files only', ['logo.jpg', 'icon.png'], ''],
  ])('with %s gives %j', (_label, files, expected) => {
    expect(logoSrc((file) => files.includes(file))).toBe(expected);
  });
});
