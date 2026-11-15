// Reads colour tokens out of the stylesheet text. Pure. The token test uses
// it so the checked values are the ones that ship.

export type TokenMap = Readonly<Record<string, string>>;

export type ThemeName = 'light' | 'dark';

// Each theme is the rule block that starts with this selector.
const SELECTORS: Readonly<Record<ThemeName | 'darkByDevice', string>> = {
  light: ':root {',
  dark: ":root[data-theme='dark'] {",
  darkByDevice: ":root:not([data-theme='light']) {",
};

/** Every `--name: #hex;` declaration in the rule block that follows `selector`. */
function hexTokensAfter(css: string, selector: string): TokenMap {
  const start = css.indexOf(selector);
  if (start === -1) throw new Error(`selector not found: ${selector}`);
  const end = css.indexOf('}', start);
  const body = css.slice(start + selector.length, end);
  const tokens: Record<string, string> = {};
  for (const match of body.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6})\s*;/gi)) {
    tokens[match[1] as string] = (match[2] as string).toLowerCase();
  }
  return tokens;
}

/** Colour tokens for a theme as written in `tokens.css`. */
export function themeTokens(css: string, theme: ThemeName): TokenMap {
  return hexTokensAfter(css, SELECTORS[theme]);
}

/** The dark colour tokens that apply when the device is set to dark. */
export function deviceDarkTokens(css: string): TokenMap {
  return hexTokensAfter(css, SELECTORS.darkByDevice);
}
