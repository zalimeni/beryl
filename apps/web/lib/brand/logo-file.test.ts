import { describe, expect, it } from 'vitest';
import { logoSources } from './logo-file';

describe('logoSources', () => {
  it.each([
    ['no file', [], { logo: '', mark: '', bust: '', icon: '' }],
    ['other files only', ['logo.jpg', 'icon.png'], { logo: '', mark: '', bust: '', icon: '' }],
    [
      'a full SVG only',
      ['logo.svg'],
      { logo: '/logo.svg', mark: '/logo.svg', bust: '/logo.svg', icon: '' },
    ],
    [
      'a full PNG only',
      ['logo.png'],
      { logo: '/logo.png', mark: '/logo.png', bust: '/logo.png', icon: '' },
    ],
    [
      'a mark PNG only',
      ['logo-mark.png'],
      { logo: '/logo-mark.png', mark: '/logo-mark.png', bust: '/logo-mark.png', icon: '' },
    ],
    [
      'a mark SVG only',
      ['logo-mark.svg'],
      { logo: '/logo-mark.svg', mark: '/logo-mark.svg', bust: '/logo-mark.svg', icon: '' },
    ],
    [
      'both PNGs',
      ['logo.png', 'logo-mark.png'],
      { logo: '/logo.png', mark: '/logo-mark.png', bust: '/logo.png', icon: '' },
    ],
    [
      'both SVGs and both PNGs, which prefers each SVG',
      ['logo.png', 'logo-mark.png', 'logo.svg', 'logo-mark.svg'],
      { logo: '/logo.svg', mark: '/logo-mark.svg', bust: '/logo.svg', icon: '' },
    ],
    [
      'a full SVG and a mark PNG',
      ['logo.svg', 'logo-mark.png'],
      { logo: '/logo.svg', mark: '/logo-mark.png', bust: '/logo.svg', icon: '' },
    ],
    [
      'a full PNG and a mark SVG',
      ['logo.png', 'logo-mark.svg'],
      { logo: '/logo.png', mark: '/logo-mark.svg', bust: '/logo.png', icon: '' },
    ],
    [
      'a bust PNG with the badge and mark',
      ['logo-bust.png', 'logo.png', 'logo-mark.png'],
      { logo: '/logo.png', mark: '/logo-mark.png', bust: '/logo-bust.png', icon: '' },
    ],
    [
      'a bust PNG alone',
      ['logo-bust.png'],
      { logo: '', mark: '', bust: '/logo-bust.png', icon: '' },
    ],
    [
      'a bust SVG and PNG, which prefers the SVG',
      ['logo-bust.png', 'logo-bust.svg'],
      { logo: '', mark: '', bust: '/logo-bust.svg', icon: '' },
    ],
    [
      'an icon PNG with the rest',
      ['logo-icon.png', 'logo.png', 'logo-mark.png'],
      { logo: '/logo.png', mark: '/logo-mark.png', bust: '/logo.png', icon: '/logo-icon.png' },
    ],
    [
      'an icon SVG and PNG, which prefers the SVG',
      ['logo-icon.png', 'logo-icon.svg'],
      { logo: '', mark: '', bust: '', icon: '/logo-icon.svg' },
    ],
  ])('with %s gives %j', (_label, files, expected) => {
    expect(logoSources((file) => files.includes(file))).toEqual(expected);
  });
});
