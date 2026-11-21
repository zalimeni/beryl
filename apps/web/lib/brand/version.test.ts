import { describe, expect, it } from 'vitest';
import { appVersion } from './version';

describe('appVersion', () => {
  it.each<[string, string | undefined, string]>([
    ['a full hash', '2e4bdb3a9c1f0d8e7b6a5c4d3e2f1a0b9c8d7e6f', '2e4bdb3'],
    ['a hash with capitals', '2E4BDB3A9C', '2e4bdb3'],
    ['a hash with spaces round it', '  2e4bdb3a9c \n', '2e4bdb3'],
    ['exactly seven characters', '2e4bdb3', '2e4bdb3'],
    ['unset', undefined, ''],
    ['empty', '', ''],
    ['too short', '2e4bd', ''],
    ['not a hash', 'not-a-commit', ''],
  ])('for %s gives the short hash or nothing', (_name, input, expected) => {
    expect(appVersion(input)).toBe(expected);
  });
});
