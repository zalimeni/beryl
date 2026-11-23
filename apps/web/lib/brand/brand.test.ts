import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import manifest from '../../app/manifest';
import { themeTokens } from '../theme/tokens';
import { BRAND_COLORS } from './colors';
import {
  ALL_ICONS,
  APPLE_TOUCH_ICON,
  appleTouchLinks,
  FAVICONS,
  faviconLinks,
  findIcon,
  glyphScale,
  groundColor,
  fromIconSource,
  ICON_ZOOM,
  markPlacement,
  MASKABLE_SAFE_ZONE,
  PWA_ICONS,
} from './icons';

const css = readFileSync(join(__dirname, '../../app/tokens.css'), 'utf8');
const light = themeTokens(css, 'light');
const dark = themeTokens(css, 'dark');

describe('brand colours', () => {
  it('match the design tokens', () => {
    expect(BRAND_COLORS.lightGround).toBe(light.ground);
    expect(BRAND_COLORS.lightBand).toBe(light.band);
    expect(BRAND_COLORS.darkBand).toBe(dark.band);
    expect(BRAND_COLORS.accent).toBe(light.accent);
    expect(BRAND_COLORS.outline).toBe(light.outline);
  });
});

describe('manifest', () => {
  const m = manifest();

  it('names the app Beryl', () => {
    expect(m.name).toBe('Beryl');
    expect(m.short_name).toBe('Beryl');
  });

  it('opens as a standalone app at the root of the site', () => {
    expect(m.display).toBe('standalone');
    expect(m.start_url).toBe('/');
    expect(m.scope).toBe('/');
  });

  it('uses the light ground and band colours from the tokens', () => {
    expect(m.background_color).toBe(light.ground);
    expect(m.theme_color).toBe(light.band);
  });

  it('lists 192 and 512 icons and a maskable one, all PNG and square', () => {
    const icons = m.icons ?? [];
    const sizes = icons.map((icon) => icon.sizes);
    expect(sizes).toContain('192x192');
    expect(sizes).toContain('512x512');
    expect(icons.some((icon) => icon.purpose === 'maskable')).toBe(true);
    for (const icon of icons) {
      expect(icon.type).toBe('image/png');
      expect(icon.src.startsWith('/pwa-icons/')).toBe(true);
      const [w, h] = (icon.sizes ?? '').split('x');
      expect(w).toBe(h);
    }
  });

  it('points every icon at a file the icon route can draw', () => {
    for (const icon of m.icons ?? []) {
      expect(findIcon(icon.src.replace('/pwa-icons/', ''))).toBeDefined();
    }
  });

  it('does not ask to receive shares, which iOS cannot send to a Home Screen app', () => {
    expect(m).not.toHaveProperty('share_target');
  });

  it('contains no real address', () => {
    expect(JSON.stringify(m)).not.toMatch(/https?:\/\//);
  });
});

describe('icons', () => {
  it('has unique file names', () => {
    expect(new Set(ALL_ICONS.map((icon) => icon.file)).size).toBe(ALL_ICONS.length);
  });

  it('keeps the maskable letter smaller than the plain one, inside the safe zone', () => {
    expect(glyphScale(true)).toBeLessThan(glyphScale(false));
    // The safe zone is a circle with 40% of the width as its radius. The glyph
    // is 62 units tall and 82 wide on the grid, so check its far corner.
    const scale = glyphScale(true);
    const halfDiagonal = (Math.hypot(62, 82) / 2) * scale; // in grid units of 100
    expect(halfDiagonal).toBeLessThanOrEqual(40);
  });

  it('finds no icon for an unknown file', () => {
    expect(findIcon('nope.png')).toBeUndefined();
  });
});

describe('logo icon rules', () => {
  const byFile = (file: string) => {
    const icon = findIcon(file);
    if (!icon) throw new Error(`no icon ${file}`);
    return icon;
  };

  it.each([
    ['icon-192.png', 192, 'ground', 1],
    ['icon-512.png', 512, 'ground', 1],
    ['icon-maskable-512.png', 512, 'band', 0.8],
    ['apple-touch-icon.png', 180, 'ground', 1],
    ['favicon-16.png', 16, 'none', 1],
    ['favicon-32.png', 32, 'none', 1],
    ['favicon-48.png', 48, 'none', 1],
  ])('%s is %dpx with ground %s and mark scale %d', (file, size, ground, scale) => {
    expect(byFile(file)).toMatchObject({ size, ground, markScale: scale });
  });

  it('keeps the maskable mark inside the safe circle of 40% radius', () => {
    const { size, markScale } = byFile('icon-maskable-512.png');
    const { inner, offset } = markPlacement(size, markScale);
    // The mark is a roundel, so its circle must sit inside the safe circle.
    expect(inner / 2).toBeLessThanOrEqual(size * 0.4);
    expect(offset * 2 + inner).toBe(size);
    expect(MASKABLE_SAFE_ZONE).toBe(0.8);
  });

  it('gives every icon the Apple touch icon needs a ground, so none is transparent', () => {
    expect(APPLE_TOUCH_ICON.ground).not.toBe('none');
    expect(groundColor(APPLE_TOUCH_ICON.ground)).toBe(light.ground);
  });

  it.each([
    ['ground', light.ground],
    ['band', light.band],
    ['none', null],
  ] as const)('maps the %s ground to %j', (ground, expected) => {
    expect(groundColor(ground)).toBe(expected);
  });

  it('puts every non-maskable icon on a full-size mark and favicons on no ground', () => {
    for (const icon of [...PWA_ICONS, ...FAVICONS, APPLE_TOUCH_ICON]) {
      if (!icon.maskable) expect(icon.markScale).toBe(1);
    }
    for (const icon of FAVICONS) expect(icon.ground).toBe('none');
  });
});

describe('fromIconSource', () => {
  it('shows the plain and Apple icons edge to edge on the cream ground', () => {
    for (const icon of [...PWA_ICONS, APPLE_TOUCH_ICON].filter((i) => !i.maskable)) {
      expect(fromIconSource(icon)).toMatchObject({ ground: 'ground', markScale: 1 });
    }
  });

  it('shrinks the zoomed source in the maskable icon back inside the safe zone', () => {
    const maskable = PWA_ICONS.find((icon) => icon.maskable);
    if (!maskable) throw new Error('no maskable icon');
    const spec = fromIconSource(maskable);
    expect(spec?.markScale).toBeCloseTo(1 / ICON_ZOOM);
    // The art's farthest point is 40% of the unzoomed square from the centre.
    expect(0.4 * ICON_ZOOM * (spec?.markScale ?? 1)).toBeLessThanOrEqual(0.4 + 1e-9);
  });

  it('leaves the tab icons on the mark', () => {
    for (const icon of FAVICONS) expect(fromIconSource(icon)).toBeNull();
  });
});

describe('markPlacement', () => {
  it.each([
    [512, 1, { inner: 512, offset: 0 }],
    [512, 0.8, { inner: 408, offset: 52 }],
    [192, 1, { inner: 192, offset: 0 }],
    [180, 1, { inner: 180, offset: 0 }],
    [16, 1, { inner: 16, offset: 0 }],
    [100, 0.5, { inner: 50, offset: 25 }],
    [101, 0.5, { inner: 49, offset: 26 }],
  ])('size %d at scale %d gives %j', (size, scale, expected) => {
    expect(markPlacement(size, scale)).toEqual(expected);
  });

  it.each([
    [100, 2, 100],
    [100, 0, 2],
    [100, -1, 2],
  ])('clamps size %d at scale %d to %d pixels', (size, scale, inner) => {
    expect(markPlacement(size, scale).inner).toBe(inner);
  });

  it('never leaves a mark off the icon', () => {
    for (const icon of ALL_ICONS) {
      const { inner, offset } = markPlacement(icon.size, icon.markScale);
      expect(offset).toBeGreaterThanOrEqual(0);
      expect(offset + inner).toBeLessThanOrEqual(icon.size);
    }
  });
});

describe('icon links', () => {
  it('lists the favicons as PNG links under /pwa-icons, each with its size', () => {
    expect(faviconLinks()).toEqual([
      { url: '/pwa-icons/favicon-16.png', sizes: '16x16', type: 'image/png' },
      { url: '/pwa-icons/favicon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/pwa-icons/favicon-48.png', sizes: '48x48', type: 'image/png' },
    ]);
  });

  it('lists one Apple touch icon at 180px', () => {
    expect(appleTouchLinks()).toEqual([
      { url: '/pwa-icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ]);
  });

  it('points every link at a file the route can build', () => {
    for (const link of [...faviconLinks(), ...appleTouchLinks()]) {
      expect(findIcon(link.url.replace('/pwa-icons/', ''))).toBeDefined();
    }
  });
});
