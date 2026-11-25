import { describe, expect, it } from 'vitest';
import { imageExtension, sniffImageType } from './sniff-image';

const bytes = (...values: number[]) => new Uint8Array(values);
const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));

describe('sniffImageType', () => {
  const cases: Array<[string, Uint8Array, string | null]> = [
    ['a JPEG', bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10), 'image/jpeg'],
    ['a PNG', bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0), 'image/png'],
    ['a WebP', bytes(...ascii('RIFF'), 1, 2, 3, 4, ...ascii('WEBP'), 0), 'image/webp'],
    [
      'a RIFF file that is not WebP (WAVE)',
      bytes(...ascii('RIFF'), 1, 2, 3, 4, ...ascii('WAVE')),
      null,
    ],
    ['a GIF', bytes(...ascii('GIF89a')), null],
    ['an SVG', bytes(...ascii('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null],
    ['an HTML page', bytes(...ascii('<!doctype html><html>')), null],
    ['a PNG cut short', bytes(0x89, 0x50, 0x4e, 0x47), null],
    ['a JPEG cut short', bytes(0xff, 0xd8), null],
    ['an empty file', bytes(), null],
  ];
  it.each(cases)('%s', (_name, input, expected) => {
    expect(sniffImageType(input)).toBe(expected);
  });
});

describe('imageExtension', () => {
  it.each([
    ['image/jpeg', 'jpg'],
    ['image/png', 'png'],
    ['image/webp', 'webp'],
  ] as const)('%s is .%s', (type, extension) => {
    expect(imageExtension(type)).toBe(extension);
  });
});
