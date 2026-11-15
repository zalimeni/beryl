// Device appearance: theme and list density. Pure.
//
// These are choices for one device, so they live in cookies and not in the
// database. The server reads them to render the right theme and density on
// the first paint, with no flash. Anything unknown falls back to the default.

export const THEMES = ['system', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

export const DENSITIES = ['roomy', 'compact'] as const;
export type Density = (typeof DENSITIES)[number];

/** Follow the device's light or dark setting. */
export const DEFAULT_THEME: Theme = 'system';
export const DEFAULT_DENSITY: Density = 'roomy';

export const THEME_COOKIE = 'beryl-theme';
export const DENSITY_COOKIE = 'beryl-density';

export const THEME_LABELS: Readonly<Record<Theme, string>> = {
  system: 'Follow device',
  light: 'Light',
  dark: 'Dark',
};

export const DENSITY_LABELS: Readonly<Record<Density, string>> = {
  roomy: 'Roomy',
  compact: 'Compact',
};

export interface Appearance {
  theme: Theme;
  density: Density;
}

/** A theme from an untrusted value, or the default. The match is exact. */
export function parseTheme(value: unknown): Theme {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value)
    ? (value as Theme)
    : DEFAULT_THEME;
}

/** A density from an untrusted value, or the default. The match is exact. */
export function parseDensity(value: unknown): Density {
  return typeof value === 'string' && (DENSITIES as readonly string[]).includes(value)
    ? (value as Density)
    : DEFAULT_DENSITY;
}

/** Read both settings with any cookie lookup, such as `(name) => store.get(name)?.value`. */
export function readAppearance(get: (name: string) => string | undefined): Appearance {
  return {
    theme: parseTheme(get(THEME_COOKIE)),
    density: parseDensity(get(DENSITY_COOKIE)),
  };
}

/**
 * Read both settings from a submitted form, with any field lookup, such as
 * `(name) => formData.get(name)`. The form fields are named `theme` and
 * `density`. An unknown or missing value becomes the default, so a forged
 * request cannot store anything else.
 */
export function readAppearanceForm(get: (name: string) => unknown): Appearance {
  return { theme: parseTheme(get('theme')), density: parseDensity(get('density')) };
}

export const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

export interface AppearanceCookieOptions {
  path: '/';
  maxAge: number;
  sameSite: 'lax';
  httpOnly: false;
  secure: boolean;
}

/**
 * Options for both cookies: one year, SameSite=Lax, the whole site. They are
 * not httpOnly, because they hold no secret and a script may read them. They
 * are marked secure wherever the site runs over HTTPS.
 */
export function appearanceCookieOptions(secure: boolean): AppearanceCookieOptions {
  return { path: '/', maxAge: COOKIE_MAX_AGE_SECONDS, sameSite: 'lax', httpOnly: false, secure };
}
