// Brand colours for the places CSS cannot reach: the web app manifest, the
// browser theme colour, and the generated icons. They repeat values from
// app/tokens.css, and lib/brand/brand.test.ts reads that file and fails if a
// value drifts. Change a token, then change it here.

export const BRAND_COLORS = {
  /** `--ground` in the light theme: the page background, and the launch screen. */
  lightGround: '#fbf6ec',
  /** `--band` in the light theme: the header band, and the browser bar. */
  lightBand: '#cdede6',
  /** `--band` in the dark theme. */
  darkBand: '#1b302d',
  /** `--accent` in the light theme: the letter on the icon. */
  accent: '#0e6f67',
  /** `--outline` in the light theme: the charcoal line around the letter. */
  outline: '#3a4649',
} as const;
