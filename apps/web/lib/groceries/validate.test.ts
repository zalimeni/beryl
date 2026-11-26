import { describe, expect, it } from 'vitest';
import { DEVICE_NAME_MAX, parseDeviceName, parseId } from './validate';

describe('parseDeviceName', () => {
  it.each<[FormDataEntryValue | null, boolean]>([
    ['Kitchen phone', true],
    ['x'.repeat(DEVICE_NAME_MAX), true],
    ['x'.repeat(DEVICE_NAME_MAX + 1), false],
    [' ', false],
    [null, false],
  ])('%j ok: %s', (input, ok) => {
    expect(parseDeviceName(input).ok).toBe(ok);
  });
});

describe('parseId', () => {
  it.each([
    ['6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b', '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b'],
    ['6F1C2A3B-4D5E-4F60-8A7B-9C0D1E2F3A4B', '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b'],
    ['nope', null],
    ['', null],
  ])('%j gives %j', (input, expected) => {
    expect(parseId(input)).toBe(expected);
  });
});
