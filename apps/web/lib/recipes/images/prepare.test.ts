import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { IMAGE_SIZES, prepareImage } = await import('./prepare');

async function make(
  format: 'jpeg' | 'png' | 'webp',
  width: number,
  height: number,
  options: { exif?: boolean } = {},
): Promise<Uint8Array> {
  const base = sharp({
    create: { width, height, channels: 3, background: { r: 200, g: 80, b: 40 } },
  });
  const withMeta = options.exif
    ? base.withExif({ IFD0: { Copyright: 'Somebody', ImageDescription: 'GPS at home' } })
    : base;
  return new Uint8Array(await withMeta[format]().toBuffer());
}

describe('prepareImage', () => {
  it.each([
    ['a JPEG', 'jpeg'],
    ['a PNG', 'png'],
    ['a WebP', 'webp'],
  ] as const)('makes a page-size WebP and a square thumbnail from %s', async (_name, format) => {
    const result = await prepareImage(await make(format, 1600, 1200));
    expect(result).not.toBeNull();
    const main = await sharp(result!.main).metadata();
    const thumb = await sharp(result!.thumb).metadata();
    expect([main.format, main.width, main.height]).toEqual(['webp', IMAGE_SIZES.pageWidth, 600]);
    expect([thumb.format, thumb.width, thumb.height]).toEqual([
      'webp',
      IMAGE_SIZES.thumbSize,
      IMAGE_SIZES.thumbSize,
    ]);
    expect(result!.hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it.each([
    ['a small picture', 300, 200, 300, 200],
    ['a tall picture', 400, 1600, 400, 1600],
    ['a picture exactly as wide as the limit', 800, 800, 800, 800],
  ])('does not enlarge %s', async (_name, width, height, wantWidth, wantHeight) => {
    const result = await prepareImage(await make('png', width, height));
    const main = await sharp(result!.main).metadata();
    expect([main.width, main.height]).toEqual([wantWidth, wantHeight]);
  });

  it('makes the same name for the same picture, and another for another', async () => {
    const one = await prepareImage(await make('png', 500, 500));
    const again = await prepareImage(await make('png', 500, 500));
    const other = await prepareImage(await make('png', 500, 501));
    expect(one!.hash).toBe(again!.hash);
    expect(one!.hash).not.toBe(other!.hash);
  });

  it('drops metadata: nothing from the source EXIF is kept', async () => {
    const result = await prepareImage(await make('jpeg', 400, 300, { exif: true }));
    const meta = await sharp(result!.main).metadata();
    expect(meta.exif).toBeUndefined();
    expect(Buffer.from(result!.main).includes('Somebody')).toBe(false);
    expect(Buffer.from(result!.main).includes('GPS at home')).toBe(false);
  });

  it('gives null when the stored picture would be over the size cap', async () => {
    const bytes = await make('jpeg', 1600, 1200);
    expect(await prepareImage(bytes)).not.toBeNull();
    expect(await prepareImage(bytes, 100)).toBeNull();
  });

  it.each([
    ['text', new TextEncoder().encode('not a picture')],
    [
      'an SVG',
      new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'),
    ],
    ['an empty file', new Uint8Array()],
    ['a JPEG header and nothing else', new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10])],
    [
      'a PNG signature and nothing else',
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    ],
  ])('gives null for %s, and does not throw', async (_name, bytes) => {
    expect(await prepareImage(bytes)).toBeNull();
  });

  it('gives null for a small file that unpacks to more pixels than the limit', async () => {
    // A solid PNG compresses to a few kilobytes, so it is far under 5 MB.
    const bomb = new Uint8Array(
      await sharp({
        create: { width: 7000, height: 6000, channels: 3, background: '#fff' },
      })
        .png({ compressionLevel: 9 })
        .toBuffer(),
    );
    expect(bomb.byteLength).toBeLessThan(5 * 1024 * 1024);
    expect(7000 * 6000).toBeGreaterThan(IMAGE_SIZES.maxInputPixels);
    expect(await prepareImage(bomb)).toBeNull();
  });
});
