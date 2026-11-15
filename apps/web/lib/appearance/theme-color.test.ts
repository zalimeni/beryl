import { describe, expect, it } from 'vitest';
import { BRAND_COLORS } from '../brand/colors';
import {
  applyThemeColor,
  themeColorsFor,
  type MetaElement,
  type ThemeColorHost,
} from './theme-color';
import { THEMES } from './settings';

const LIGHT = '(prefers-color-scheme: light)';
const DARK = '(prefers-color-scheme: dark)';

describe('themeColorsFor', () => {
  it.each([
    ['light', [{ color: BRAND_COLORS.lightBand }]],
    ['dark', [{ color: BRAND_COLORS.darkBand }]],
    [
      'system',
      [
        { media: LIGHT, color: BRAND_COLORS.lightBand },
        { media: DARK, color: BRAND_COLORS.darkBand },
      ],
    ],
  ] as const)('for the %s theme gives %j', (theme, expected) => {
    expect(themeColorsFor(theme)).toEqual(expected);
  });

  it('has no media on a chosen theme, so the device setting cannot override it', () => {
    for (const theme of ['light', 'dark'] as const) {
      expect(themeColorsFor(theme).every((tag) => tag.media === undefined)).toBe(true);
    }
  });

  it('is always one of the band colours', () => {
    const bands = [BRAND_COLORS.lightBand, BRAND_COLORS.darkBand];
    for (const theme of THEMES) {
      for (const tag of themeColorsFor(theme)) expect(bands).toContain(tag.color);
    }
  });
});

/** A fake tag that remembers its attributes. */
function fakeMeta(attributes: Record<string, string> = {}): MetaElement & {
  attributes: Record<string, string>;
} {
  const store = { ...attributes };
  return {
    attributes: store,
    setAttribute: (name, value) => {
      store[name] = value;
    },
    removeAttribute: (name) => {
      delete store[name];
    },
  };
}

function fakeHost(initial: number) {
  const metas = Array.from({ length: initial }, () => fakeMeta({ name: 'theme-color' }));
  const host: ThemeColorHost = {
    existing: () => [...metas],
    add: () => {
      const meta = fakeMeta({ name: 'theme-color' });
      metas.push(meta);
      return meta;
    },
  };
  return { host, metas };
}

describe('applyThemeColor', () => {
  it('turns the two device-following tags into one chosen colour', () => {
    const { host, metas } = fakeHost(2);
    applyThemeColor(host, 'system');
    applyThemeColor(host, 'dark');
    for (const meta of metas) {
      expect(meta.attributes.content).toBe(BRAND_COLORS.darkBand);
      expect(meta.attributes).not.toHaveProperty('media');
    }
  });

  it('adds the second tag when going from a chosen theme back to the device setting', () => {
    const { host, metas } = fakeHost(1);
    applyThemeColor(host, 'light');
    expect(metas).toHaveLength(1);
    applyThemeColor(host, 'system');
    expect(metas.map((meta) => [meta.attributes.media, meta.attributes.content])).toEqual([
      [LIGHT, BRAND_COLORS.lightBand],
      [DARK, BRAND_COLORS.darkBand],
    ]);
  });

  it('adds a tag when the page has none', () => {
    const { host, metas } = fakeHost(0);
    expect(applyThemeColor(host, 'dark')).toBe(1);
    expect(metas).toHaveLength(1);
    expect(metas[0]?.attributes).toEqual({
      name: 'theme-color',
      content: BRAND_COLORS.darkBand,
    });
  });

  it('goes back to the saved colour, as a failed save does', () => {
    const { host, metas } = fakeHost(2);
    applyThemeColor(host, 'system');
    const saved = metas.map((meta) => ({ ...meta.attributes }));
    applyThemeColor(host, 'dark');
    applyThemeColor(host, 'system');
    expect(metas.map((meta) => meta.attributes)).toEqual(saved);
  });
});
