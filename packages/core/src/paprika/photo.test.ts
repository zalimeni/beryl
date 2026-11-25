import { describe, expect, it } from 'vitest';
import { MAX_IMAGE_BYTES } from '../recipe-import/sniff-image';
import { readPaprikaPhoto } from './photo';

const b64 = (bytes: number[] | Uint8Array) => Buffer.from(bytes).toString('base64');
const JPEG = [0xff, 0xd8, 0xff, 0xe0, 1, 2, 3];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7];
const text = (value: string) => [...value].map((char) => char.charCodeAt(0));

describe('readPaprikaPhoto', () => {
  const good: Array<[string, unknown, string]> = [
    ['a JPEG', { photo_data: b64(JPEG) }, 'image/jpeg'],
    ['a PNG', { photo_data: b64(PNG) }, 'image/png'],
    [
      'base64 broken over lines',
      { photo_data: b64(JPEG).replace(/(.{4})/g, '$1\n') },
      'image/jpeg',
    ],
  ];
  it.each(good)('reads %s', (_name, recipe, type) => {
    expect(readPaprikaPhoto(recipe)?.type).toBe(type);
  });

  it('returns the decoded bytes', () => {
    expect([...(readPaprikaPhoto({ photo_data: b64(JPEG) })?.bytes ?? [])]).toEqual(JPEG);
  });

  const bad: Array<[string, unknown]> = [
    ['a recipe with no photo', { name: 'Soup' }],
    ['a null photo', { photo_data: null }],
    ['a number', { photo_data: 5 }],
    ['an empty string', { photo_data: '' }],
    ['text that is not base64', { photo_data: 'not base64 at all!' }],
    ['base64 of the wrong length', { photo_data: 'abc' }],
    ['base64 of a GIF', { photo_data: b64(text('GIF89a....')) }],
    ['base64 of an SVG', { photo_data: b64(text('<svg xmlns="http://www.w3.org/2000/svg"/>')) }],
    ['base64 of an HTML page', { photo_data: b64(text('<html></html>')) }],
    ['the made-up filler of the test fixtures', { photo_data: 'AAAA'.repeat(10) }],
    ['a value that is not an object', 'photo_data'],
    ['an array', [{ photo_data: b64(JPEG) }]],
    ['null', null],
    ['a photo in the prototype only', Object.create({ photo_data: b64(JPEG) })],
  ];
  it.each(bad)('gives null for %s', (_name, recipe) => {
    expect(readPaprikaPhoto(recipe)).toBeNull();
  });

  it('refuses a photo over 5 MB without decoding it', () => {
    const big = new Uint8Array(MAX_IMAGE_BYTES + 3);
    big.set(JPEG);
    expect(readPaprikaPhoto({ photo_data: b64(big) })).toBeNull();
  });

  it('accepts a photo of exactly 5 MB', () => {
    const exact = new Uint8Array(MAX_IMAGE_BYTES);
    exact.set(JPEG);
    expect(readPaprikaPhoto({ photo_data: b64(exact) })?.bytes.length).toBe(MAX_IMAGE_BYTES);
  });
});
