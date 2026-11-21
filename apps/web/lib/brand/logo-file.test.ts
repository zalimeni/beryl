import { describe, expect, it } from 'vitest';
import { cookSources, cookSrc, parseCookSources, logoSources } from './logo-file';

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

describe('cookSources', () => {
  it.each([
    ['no file', [] as string[], {}],
    ['one PNG', ['cook-worried.png'], { worried: '/cook-worried.png' }],
    ['an SVG and a PNG, SVG first', ['cook-book.png', 'cook-book.svg'], { book: '/cook-book.svg' }],
    [
      'two poses and a stray file',
      ['cook-sheet.png', 'cook-thumbs-up.png', 'cook-sad.png'],
      { sheet: '/cook-sheet.png', 'thumbs-up': '/cook-thumbs-up.png' },
    ],
  ])('with %s finds the right files', (_label, files, expected) => {
    expect(cookSources((file) => files.includes(file))).toEqual(expected);
  });
});

describe('parseCookSources', () => {
  it.each([
    ['nothing', undefined, {}],
    ['an empty string', '', {}],
    ['bad JSON', '{oops', {}],
    ['a non-object', '"x"', {}],
    ['null', 'null', {}],
    ['a good map', '{"book":"/cook-book.png"}', { book: '/cook-book.png' }],
    ['an unknown pose and an empty address', '{"sad":"/a.png","book":""}', {}],
  ])('reads %s', (_label, json, expected) => {
    expect(parseCookSources(json)).toEqual(expected);
  });
});

describe('cookSrc', () => {
  it.each([
    [
      'the pose file when it exists',
      { worried: '/cook-worried.png' },
      '/logo-bust.png',
      '/cook-worried.png',
    ],
    ['the bust when the pose file is missing', {}, '/logo-bust.png', '/logo-bust.png'],
    ['nothing when there is no bust either', {}, '', ''],
  ])('gives %s', (_label, sources, bust, expected) => {
    expect(cookSrc('worried', sources, bust)).toBe(expected);
  });
});
