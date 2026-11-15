// Apply a theme and density to the page without a reload. Pure: it takes the
// element, so it is unit tested without a browser.

import { parseDensity, parseTheme, type Appearance } from './settings';

/** The part of an element this needs: its `data-*` attributes. */
export interface DatasetHolder {
  dataset: { theme?: string; density?: string };
}

/**
 * Set `data-theme` and `data-density` on the root element, as the server does
 * on the first paint, so the stylesheet shows the choice at once. Values are
 * checked again here, and an unknown one becomes the default.
 */
export function applyAppearance(root: DatasetHolder, appearance: Appearance): void {
  root.dataset.theme = parseTheme(appearance.theme);
  root.dataset.density = parseDensity(appearance.density);
}
