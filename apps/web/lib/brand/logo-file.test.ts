import { describe, expect, it } from 'vitest';
import { logoSources } from './logo-file';

describe('logoSources', () => {
  it.each([
    ['no file', [], { logo: '', mark: '' }],
    ['other files only', ['logo.jpg', 'icon.png'], { logo: '', mark: '' }],
    ['a full SVG only', ['logo.svg'], { logo: '/logo.svg', mark: '/logo.svg' }],
    ['a full PNG only', ['logo.png'], { logo: '/logo.png', mark: '/logo.png' }],
    ['a mark PNG only', ['logo-mark.png'], { logo: '/logo-mark.png', mark: '/logo-mark.png' }],
    ['a mark SVG only', ['logo-mark.svg'], { logo: '/logo-mark.svg', mark: '/logo-mark.svg' }],
    ['both PNGs', ['logo.png', 'logo-mark.png'], { logo: '/logo.png', mark: '/logo-mark.png' }],
    [
      'both SVGs and both PNGs, which prefers each SVG',
      ['logo.png', 'logo-mark.png', 'logo.svg', 'logo-mark.svg'],
      { logo: '/logo.svg', mark: '/logo-mark.svg' },
    ],
    [
      'a full SVG and a mark PNG',
      ['logo.svg', 'logo-mark.png'],
      { logo: '/logo.svg', mark: '/logo-mark.png' },
    ],
    [
      'a full PNG and a mark SVG',
      ['logo.png', 'logo-mark.svg'],
      { logo: '/logo.png', mark: '/logo-mark.svg' },
    ],
  ])('with %s gives %j', (_label, files, expected) => {
    expect(logoSources((file) => files.includes(file))).toEqual(expected);
  });
});
