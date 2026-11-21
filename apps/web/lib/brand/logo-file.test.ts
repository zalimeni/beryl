import { describe, expect, it } from 'vitest';
import { logoSources } from './logo-file';

describe('logoSources', () => {
  it.each([
    ['no file', [], { logo: '', mark: '', bust: '' }],
    ['other files only', ['logo.jpg', 'icon.png'], { logo: '', mark: '', bust: '' }],
    ['a full SVG only', ['logo.svg'], { logo: '/logo.svg', mark: '/logo.svg', bust: '/logo.svg' }],
    ['a full PNG only', ['logo.png'], { logo: '/logo.png', mark: '/logo.png', bust: '/logo.png' }],
    [
      'a mark PNG only',
      ['logo-mark.png'],
      { logo: '/logo-mark.png', mark: '/logo-mark.png', bust: '/logo-mark.png' },
    ],
    [
      'a mark SVG only',
      ['logo-mark.svg'],
      { logo: '/logo-mark.svg', mark: '/logo-mark.svg', bust: '/logo-mark.svg' },
    ],
    [
      'both PNGs',
      ['logo.png', 'logo-mark.png'],
      { logo: '/logo.png', mark: '/logo-mark.png', bust: '/logo.png' },
    ],
    [
      'both SVGs and both PNGs, which prefers each SVG',
      ['logo.png', 'logo-mark.png', 'logo.svg', 'logo-mark.svg'],
      { logo: '/logo.svg', mark: '/logo-mark.svg', bust: '/logo.svg' },
    ],
    [
      'a full SVG and a mark PNG',
      ['logo.svg', 'logo-mark.png'],
      { logo: '/logo.svg', mark: '/logo-mark.png', bust: '/logo.svg' },
    ],
    [
      'a full PNG and a mark SVG',
      ['logo.png', 'logo-mark.svg'],
      { logo: '/logo.png', mark: '/logo-mark.svg', bust: '/logo.png' },
    ],
    [
      'a bust PNG with the badge and mark',
      ['logo-bust.png', 'logo.png', 'logo-mark.png'],
      { logo: '/logo.png', mark: '/logo-mark.png', bust: '/logo-bust.png' },
    ],
    ['a bust PNG alone', ['logo-bust.png'], { logo: '', mark: '', bust: '/logo-bust.png' }],
    [
      'a bust SVG and PNG, which prefers the SVG',
      ['logo-bust.png', 'logo-bust.svg'],
      { logo: '', mark: '', bust: '/logo-bust.svg' },
    ],
  ])('with %s gives %j', (_label, files, expected) => {
    expect(logoSources((file) => files.includes(file))).toEqual(expected);
  });
});
