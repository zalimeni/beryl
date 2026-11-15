import { describe, expect, it } from 'vitest';
import {
  appearanceCookieOptions,
  COOKIE_MAX_AGE_SECONDS,
  DEFAULT_DENSITY,
  DEFAULT_THEME,
  DENSITY_COOKIE,
  parseDensity,
  parseTheme,
  readAppearance,
  readAppearanceForm,
  THEME_COOKIE,
} from './settings';

describe('defaults', () => {
  it('follow the device and use roomy lists', () => {
    expect(DEFAULT_THEME).toBe('system');
    expect(DEFAULT_DENSITY).toBe('roomy');
  });
});

describe('parseTheme', () => {
  it.each([
    ['system', 'system'],
    ['light', 'light'],
    ['dark', 'dark'],
  ] as const)('keeps %j', (value, expected) => {
    expect(parseTheme(value)).toBe(expected);
  });

  it.each([
    undefined,
    null,
    '',
    ' dark',
    'Dark',
    'DARK',
    'auto',
    'sepia',
    '<script>',
    42,
    true,
    ['dark'],
    { theme: 'dark' },
  ])('falls back to the default for %j', (value) => {
    expect(parseTheme(value)).toBe(DEFAULT_THEME);
  });
});

describe('parseDensity', () => {
  it.each([
    ['roomy', 'roomy'],
    ['compact', 'compact'],
  ] as const)('keeps %j', (value, expected) => {
    expect(parseDensity(value)).toBe(expected);
  });

  it.each([undefined, null, '', 'Compact', 'dense', ' roomy', 1, ['compact']])(
    'falls back to the default for %j',
    (value) => {
      expect(parseDensity(value)).toBe(DEFAULT_DENSITY);
    },
  );
});

const from = (cookies: Record<string, string>) => (name: string) => cookies[name];

describe('readAppearance', () => {
  it('reads both cookies', () => {
    expect(readAppearance(from({ [THEME_COOKIE]: 'dark', [DENSITY_COOKIE]: 'compact' }))).toEqual({
      theme: 'dark',
      density: 'compact',
    });
  });

  it('uses the defaults when there are no cookies', () => {
    expect(readAppearance(from({}))).toEqual({ theme: 'system', density: 'roomy' });
  });

  it('falls back for each unknown value on its own', () => {
    expect(readAppearance(from({ [THEME_COOKIE]: 'neon', [DENSITY_COOKIE]: 'compact' }))).toEqual({
      theme: 'system',
      density: 'compact',
    });
    expect(readAppearance(from({ [THEME_COOKIE]: 'light', [DENSITY_COOKIE]: 'tiny' }))).toEqual({
      theme: 'light',
      density: 'roomy',
    });
  });
});

describe('readAppearanceForm', () => {
  const form = (fields: Record<string, unknown>) => (name: string) => fields[name];

  it('reads the theme and density fields', () => {
    expect(readAppearanceForm(form({ theme: 'light', density: 'compact' }))).toEqual({
      theme: 'light',
      density: 'compact',
    });
  });

  it('uses the defaults for missing fields', () => {
    expect(readAppearanceForm(form({}))).toEqual({ theme: 'system', density: 'roomy' });
  });

  it('uses the default for each forged or non-text value', () => {
    expect(readAppearanceForm(form({ theme: '<script>', density: new Blob([]) }))).toEqual({
      theme: 'system',
      density: 'roomy',
    });
  });

  it('agrees with the cookie reader, so a saved choice reads back the same', () => {
    const saved = readAppearanceForm(form({ theme: 'dark', density: 'compact' }));
    expect(
      readAppearance(from({ [THEME_COOKIE]: saved.theme, [DENSITY_COOKIE]: saved.density })),
    ).toEqual(saved);
  });
});

describe('appearanceCookieOptions', () => {
  it('lasts one year, is SameSite=Lax, covers the whole site, and is readable by scripts', () => {
    expect(appearanceCookieOptions(false)).toEqual({
      path: '/',
      maxAge: 31_536_000,
      sameSite: 'lax',
      httpOnly: false,
      secure: false,
    });
    expect(COOKIE_MAX_AGE_SECONDS).toBe(31_536_000);
  });

  it('can mark the cookies secure', () => {
    expect(appearanceCookieOptions(true).secure).toBe(true);
  });
});
