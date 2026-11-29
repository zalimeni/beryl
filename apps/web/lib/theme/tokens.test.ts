import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrastRatio, luminance, parseHex } from './contrast';
import { deviceDarkTokens, themeTokens, type ThemeName } from './tokens';

const css = readFileSync(join(__dirname, '../../app/tokens.css'), 'utf8');

const THEMES: readonly ThemeName[] = ['light', 'dark'];

/** Text colour, background colour. Each pair is used for text in the app. */
const TEXT_PAIRS: readonly (readonly [string, string])[] = [
  ['text', 'ground'],
  ['text', 'surface'],
  // The page title in the app bar, and the section name beside it.
  ['text', 'band'],
  ['muted', 'ground'],
  ['muted', 'surface'],
  ['muted', 'band'],
  ['on-accent', 'accent'],
  // The app bar's primary button (on-accent on accent, above) and its pressed
  // and hover fill. Its edge against the band is the accent boundary pair below.
  ['on-accent', 'accent-tint-text'],
  ['accent', 'ground'],
  ['accent', 'surface'],
  ['accent', 'band'],
  ['accent', 'accent-tint'],
  ['accent-tint-text', 'accent-tint'],
  ['accent-tint-text', 'ground'],
  ['accent-tint-text', 'surface'],
  ['keep-text', 'keep-bg'],
  ['to-try-text', 'to-try-bg'],
  ['retired-text', 'retired-bg'],
  ['caution', 'ground'],
  ['caution', 'surface'],
  ['caution', 'caution-bg'],
  ['danger', 'ground'],
  ['danger', 'surface'],
  ['on-danger', 'danger'],
  ['badge-text', 'badge-bg'],
  ['swatch-letter', 'swatch-1'],
  ['swatch-letter', 'swatch-2'],
  ['swatch-letter', 'swatch-3'],
  ['swatch-letter', 'swatch-4'],
];

/** Lines and rings that identify a control. They need 3:1, not 4.5:1. */
const BOUNDARY_PAIRS: readonly (readonly [string, string])[] = [
  ['outline', 'ground'],
  ['outline', 'surface'],
  ['accent', 'ground'],
  // The placeholder logo mark: the accent B and the outline on a surface tile,
  // in the app bar. The accent edge of the bar button is the band pair.
  ['accent', 'surface'],
  ['accent', 'band'],
];

const TEXT_MINIMUM = 4.5;
const BOUNDARY_MINIMUM = 3;

describe('contrast maths', () => {
  it('matches known values', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 5);
    expect(luminance('#000000')).toBe(0);
  });

  it('does not depend on the order of the colours', () => {
    expect(contrastRatio('#0e6f67', '#fbf6ec')).toBe(contrastRatio('#fbf6ec', '#0e6f67'));
  });

  it.each(['red', '#fff', '#12345', '#gggggg', ''])('rejects %j', (value) => {
    expect(() => parseHex(value)).toThrow();
  });
});

describe.each(THEMES)('%s theme tokens', (theme) => {
  const tokens = themeTokens(css, theme);

  it.each(TEXT_PAIRS)('text %s on %s reaches 4.5:1', (foreground, background) => {
    const fg = tokens[foreground];
    const bg = tokens[background];
    expect(fg, `token ${foreground} is missing`).toBeDefined();
    expect(bg, `token ${background} is missing`).toBeDefined();
    const ratio = contrastRatio(fg as string, bg as string);
    expect(ratio, `${foreground} ${fg} on ${background} ${bg}`).toBeGreaterThanOrEqual(
      TEXT_MINIMUM,
    );
  });

  it.each(BOUNDARY_PAIRS)('boundary %s against %s reaches 3:1', (line, background) => {
    const ratio = contrastRatio(tokens[line] as string, tokens[background] as string);
    expect(ratio, `${line} on ${background}`).toBeGreaterThanOrEqual(BOUNDARY_MINIMUM);
  });
});

describe('theme definitions', () => {
  it('give the light and dark themes the same token names', () => {
    expect(Object.keys(themeTokens(css, 'dark')).sort()).toEqual(
      Object.keys(themeTokens(css, 'light')).sort(),
    );
  });

  it('keep the follow-the-device dark copy equal to the chosen dark copy', () => {
    expect(deviceDarkTokens(css)).toEqual(themeTokens(css, 'dark'));
  });
});
