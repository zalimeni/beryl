import { describe, expect, it } from 'vitest';
import { normalizeText } from './text';

describe('normalizeText', () => {
  it.each([
    ['  Olive   Oil ', 'olive oil'],
    ['TOMATO', 'tomato'],
    ['red\tonion\n', 'red onion'],
    ['', ''],
  ])('normalizes %j to %j', (input, expected) => {
    expect(normalizeText(input)).toBe(expected);
  });
});
