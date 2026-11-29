import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrastRatio } from '../../../lib/theme/contrast';
import { deviceDarkTokens, themeTokens } from '../../../lib/theme/tokens';

const css = readFileSync(join(__dirname, '../../tokens.css'), 'utf8');

// Text on the focus card's tinted ground (--accent-tint) and the filled badge.
const PAIRS = [
  ['text', 'accent-tint'],
  ['accent-tint-text', 'accent-tint'],
  ['accent', 'accent-tint'],
  ['on-accent', 'accent'],
] as const;

describe.each(['light', 'dark'] as const)('the focus card in the %s theme', (theme) => {
  const tokens = themeTokens(css, theme);
  it.each(PAIRS)('%s on %s reaches 4.5:1', (fg, bg) => {
    expect(contrastRatio(tokens[fg] as string, tokens[bg] as string)).toBeGreaterThanOrEqual(4.5);
  });
});

it('uses the same dark values when the device chooses dark', () => {
  expect(deviceDarkTokens(css)['accent-tint']).toBe(themeTokens(css, 'dark')['accent-tint']);
});
