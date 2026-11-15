// The colour of the browser bar and the phone's status bar. Pure: it is the
// `theme-color` meta tags for a saved theme, and a way to change them on a page
// that is already open, so it is unit tested without a browser.
//
// The bar is the aqua band, so each theme uses its own band colour. When the
// saved theme is Light or Dark, there is one tag with that theme's colour, so
// the bar follows the choice and not the device. When it is Follow device,
// there are two tags, each for one of the device's colour schemes, as CSS does.

import { BRAND_COLORS } from '../brand/colors';
import type { Theme } from './settings';

/** One `theme-color` tag. With no `media`, it always applies. */
export interface ThemeColor {
  media?: string;
  color: string;
}

/** The tags for a saved theme, in the order they are written. */
export function themeColorsFor(theme: Theme): ThemeColor[] {
  switch (theme) {
    case 'light':
      return [{ color: BRAND_COLORS.lightBand }];
    case 'dark':
      return [{ color: BRAND_COLORS.darkBand }];
    case 'system':
      return [
        { media: '(prefers-color-scheme: light)', color: BRAND_COLORS.lightBand },
        { media: '(prefers-color-scheme: dark)', color: BRAND_COLORS.darkBand },
      ];
  }
}

/** The part of a `meta` element this needs. */
export interface MetaElement {
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}

/** The page's `theme-color` tags: those there now, and a way to add one. */
export interface ThemeColorHost {
  existing(): MetaElement[];
  add(): MetaElement;
}

/**
 * Make the page's `theme-color` tags match `theme`, at once. It changes the
 * tags already in the page where it can, adding one only when it needs more.
 * A tag it does not need is not removed, because the page owns it: it takes
 * the last colour wanted, so a spare tag cannot disagree with the others.
 * Returns the number of tags that carry a wanted colour.
 */
export function applyThemeColor(host: ThemeColorHost, theme: Theme): number {
  const wanted = themeColorsFor(theme);
  const metas = host.existing();
  while (metas.length < wanted.length) metas.push(host.add());
  metas.forEach((meta, index) => {
    const { media, color } = wanted[Math.min(index, wanted.length - 1)] as ThemeColor;
    meta.setAttribute('content', color);
    if (media === undefined) meta.removeAttribute('media');
    else meta.setAttribute('media', media);
  });
  return wanted.length;
}

/** The host for a real page: the `theme-color` tags in its head. */
export function documentThemeColorHost(
  doc: Pick<Document, 'head' | 'createElement'>,
): ThemeColorHost {
  return {
    existing: () => Array.from(doc.head.querySelectorAll('meta[name="theme-color"]')),
    add: () => {
      const meta = doc.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      doc.head.appendChild(meta);
      return meta;
    },
  };
}
