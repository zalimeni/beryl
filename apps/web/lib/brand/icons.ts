// The install icons and the browser tab icons. Pure: sizes, file names and
// the sizing maths, shared by the manifest, the page metadata and the icon
// route, so they cannot disagree.
//
// When `public/logo-mark.*` (or `logo.*`) exists, the route builds each icon
// from that image at build time (see `render-logo-icon.ts`). When it does not,
// the route draws the placeholder B instead.

import { BRAND_COLORS } from './colors';

/** What sits behind the logo mark: nothing, the cream page ground, or the aqua band. */
export type IconGround = 'none' | 'ground' | 'band';

export interface PwaIcon {
  /** The file name in the URL, under /pwa-icons/. */
  file: string;
  /** Width and height in pixels. The icons are square. */
  size: number;
  /**
   * A maskable icon fills the whole square and keeps the picture inside the
   * centre, because a phone may crop it to a circle or a rounded square.
   */
  maskable: boolean;
  /** The colour behind the mark. `none` keeps the transparency. */
  ground: IconGround;
  /** The mark's width as a share of the icon's width. */
  markScale: number;
}

/** The share of a maskable icon that is always visible: a circle of 40% radius. */
export const MASKABLE_SAFE_ZONE = 0.8;

/** The icons the web app manifest lists. */
export const PWA_ICONS: readonly PwaIcon[] = [
  { file: 'icon-192.png', size: 192, maskable: false, ground: 'ground', markScale: 1 },
  { file: 'icon-512.png', size: 512, maskable: false, ground: 'ground', markScale: 1 },
  {
    file: 'icon-maskable-512.png',
    size: 512,
    maskable: true,
    ground: 'band',
    markScale: MASKABLE_SAFE_ZONE,
  },
];

/** Small icons for the browser tab. They keep the mark's transparency. */
export const FAVICONS: readonly PwaIcon[] = [16, 32, 48].map((size) => ({
  file: `favicon-${size}.png`,
  size,
  maskable: false,
  ground: 'none',
  markScale: 1,
}));

/**
 * The iPhone Home Screen icon. iOS fills transparency with black, so it sits
 * on the cream ground and has no transparent pixel. iOS rounds the corners.
 */
export const APPLE_TOUCH_ICON: PwaIcon = {
  file: 'apple-touch-icon.png',
  size: 180,
  maskable: false,
  ground: 'ground',
  markScale: 1,
};

/** Every icon the route serves. */
export const ALL_ICONS: readonly PwaIcon[] = [...PWA_ICONS, ...FAVICONS, APPLE_TOUCH_ICON];

/** The icon for a file name, or undefined. */
export function findIcon(file: string): PwaIcon | undefined {
  return ALL_ICONS.find((icon) => icon.file === file);
}

/** The colour behind the mark, or null to keep the transparency. */
export function groundColor(ground: IconGround): string | null {
  switch (ground) {
    case 'ground':
      return BRAND_COLORS.lightGround;
    case 'band':
      return BRAND_COLORS.lightBand;
    case 'none':
      return null;
  }
}

/** Where the mark goes in an icon: its side in pixels, and its offset from the top and left. */
export interface MarkPlacement {
  inner: number;
  offset: number;
}

/**
 * Size and place the mark in a square icon of `size` pixels, centred. The side
 * is rounded down to a whole pixel, so a scaled mark is never larger than
 * asked (the maskable safe zone depends on that). It is also made to differ
 * from `size` by an even number, so the margin is the same on both sides. It
 * is never below 1 or above the icon.
 */
export function markPlacement(size: number, scale: number): MarkPlacement {
  let inner = Math.min(size, Math.max(1, Math.floor(size * scale)));
  if ((size - inner) % 2 !== 0) inner = inner > 1 ? inner - 1 : inner + 1;
  return { inner, offset: (size - inner) / 2 };
}

/**
 * How far the Home Screen icon source (`logo-icon.*`) is zoomed in: the art
 * spans about 84% of the square, up from 63%. `docs/design-assets/icon.py`
 * makes the file and keeps the same number.
 */
export const ICON_ZOOM = 4 / 3;

/**
 * The icon as drawn from the Home Screen icon source (`logo-icon.*`). That
 * picture is on the cream ground and zoomed in (see `ICON_ZOOM`), so the plain
 * and Apple icons show it edge to edge. The maskable icon shows it smaller, by
 * the same zoom, so the art stays inside the safe zone. The tab icons (no
 * ground) keep the small mark, because the badge does not read at 16px.
 */
export function fromIconSource(icon: PwaIcon): PwaIcon | null {
  if (icon.ground === 'none') return null;
  return { ...icon, ground: 'ground', markScale: icon.maskable ? 1 / ICON_ZOOM : 1 };
}

/** A `<link>` for the page head: where the icon is, and its size. */
export interface IconLink {
  url: string;
  sizes: string;
  type: 'image/png';
}

function toLink(icon: PwaIcon): IconLink {
  return { url: `/pwa-icons/${icon.file}`, sizes: `${icon.size}x${icon.size}`, type: 'image/png' };
}

/** The `icon` links for the page head: the browser tab sizes. */
export function faviconLinks(): IconLink[] {
  return FAVICONS.map(toLink);
}

/** The `apple-touch-icon` link for the page head. */
export function appleTouchLinks(): IconLink[] {
  return [toLink(APPLE_TOUCH_ICON)];
}

/** The letter's share of the icon's width. The maskable one keeps to the safe zone. */
export function glyphScale(maskable: boolean): number {
  return maskable ? 0.58 : 0.78;
}

// A heavy "B" drawn as shapes on a 100 by 100 grid, so the icon needs no font
// file. The outer outline and the two holes are one path, filled even-odd.
export const GLYPH_PATH =
  'M22 12H54C72 12 80 22 80 34C80 43 75 49 68 52C78 55 84 62 84 72C84 86 74 94 56 94H22Z' +
  'M40 27V46H52C58 46 61 43 61 36.5C61 30 58 27 52 27Z' +
  'M40 60V79H54C61 79 65 76 65 69.5C65 63 61 60 54 60Z';

/** Moves the glyph's middle (53, 53) to the middle of the grid, then scales it. */
export function glyphTransform(scale: number): string {
  return `translate(50 50) scale(${scale}) translate(-53 -53)`;
}
