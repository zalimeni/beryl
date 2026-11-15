import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import { ALL_ICONS, PWA_ICONS } from './icons';
import { renderLogoIcon } from './render-logo-icon';

// A small red roundel on transparency stands in for the logo, so the test
// needs no real image. It checks sizes and transparency, not image bytes.
let roundelPng: Uint8Array;
const roundelSvg = new TextEncoder().encode(
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="32" fill="#c00"/></svg>',
);

beforeAll(async () => {
  roundelPng = await sharp(roundelSvg).resize(64, 64).png().toBuffer();
});

async function stats(png: Uint8Array) {
  const image = sharp(png);
  const meta = await image.metadata();
  const { data, info } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const alphaAt = (x: number, y: number) => data[(y * info.width + x) * 4 + 3];
  return { meta, alphaAt, size: info.width };
}

describe('renderLogoIcon', () => {
  it.each(ALL_ICONS.map((icon) => [icon.file, icon] as const))(
    '%s is a square PNG of its size',
    async (_file, icon) => {
      const { meta } = await stats(await renderLogoIcon(roundelPng, icon));
      expect(meta.format).toBe('png');
      expect(meta.width).toBe(icon.size);
      expect(meta.height).toBe(icon.size);
    },
  );

  it.each(ALL_ICONS.filter((icon) => icon.ground !== 'none').map((icon) => [icon.file, icon]))(
    '%s has no alpha channel and no transparent pixel',
    async (_file, icon) => {
      const { meta, alphaAt, size } = await stats(await renderLogoIcon(roundelPng, icon as never));
      expect(meta.hasAlpha).toBe(false);
      expect(alphaAt(0, 0)).toBe(255);
      expect(alphaAt(size - 1, size - 1)).toBe(255);
    },
  );

  it('keeps the corners of a favicon transparent', async () => {
    const favicon = ALL_ICONS.find((icon) => icon.file === 'favicon-48.png');
    if (!favicon) throw new Error('no favicon');
    const { alphaAt, size } = await stats(await renderLogoIcon(roundelPng, favicon));
    expect(alphaAt(0, 0)).toBe(0);
    expect(alphaAt(size / 2, size / 2)).toBe(255);
  });

  it('leaves a margin around the maskable mark', async () => {
    const maskable = PWA_ICONS.find((icon) => icon.maskable);
    if (!maskable) throw new Error('no maskable icon');
    const { meta } = await stats(await renderLogoIcon(roundelPng, maskable));
    expect(meta.width).toBe(512);
    const raw = await sharp(await renderLogoIcon(roundelPng, maskable))
      .raw()
      .toBuffer();
    const channels = 3;
    const at = (x: number, y: number) =>
      raw.subarray((y * 512 + x) * channels, (y * 512 + x) * channels + channels);
    // The corner is the band colour (#cdede6), the middle is the red mark.
    expect([...at(2, 2)]).toEqual([0xcd, 0xed, 0xe6]);
    expect([...at(256, 256)]).toEqual([0xcc, 0x00, 0x00]);
    expect([...at(30, 256)]).toEqual([0xcd, 0xed, 0xe6]);
  });

  it('reads an SVG logo as well as a PNG', async () => {
    const icon = PWA_ICONS[0];
    if (!icon) throw new Error('no icon');
    const { meta } = await stats(await renderLogoIcon(roundelSvg, icon));
    expect(meta.width).toBe(192);
  });
});
