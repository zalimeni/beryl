import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import manifest from '../../app/manifest';
import { themeTokens } from '../theme/tokens';
import { BRAND_COLORS } from './colors';
import { findPwaIcon, glyphScale, PWA_ICONS } from './icons';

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
      expect(findPwaIcon(icon.src.replace('/pwa-icons/', ''))).toBeDefined();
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
    expect(new Set(PWA_ICONS.map((icon) => icon.file)).size).toBe(PWA_ICONS.length);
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
    expect(findPwaIcon('nope.png')).toBeUndefined();
  });
});
