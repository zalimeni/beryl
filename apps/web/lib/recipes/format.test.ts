import { describe, expect, it } from 'vitest';
import { formatMinutes, formatRating, formatTimes, isWebAddress, sourceLabel } from './format';

describe('formatMinutes', () => {
  it.each([
    [0, '0 min'],
    [5, '5 min'],
    [59, '59 min'],
    [60, '1 h'],
    [90, '1 h 30 min'],
    [125, '2 h 5 min'],
    [-4, '0 min'],
  ])('formats %i', (minutes, expected) => {
    expect(formatMinutes(minutes)).toBe(expected);
  });
});

describe('formatTimes', () => {
  it.each([
    [15, 30, '15 min active · 30 min unattended'],
    [15, null, '15 min active'],
    [null, 120, '2 h unattended'],
    [0, 0, '0 min active · 0 min unattended'],
    [null, null, null],
  ])('formats %j and %j', (active, unattended, expected) => {
    expect(formatTimes(active, unattended)).toBe(expected);
  });
});

describe('formatRating', () => {
  it.each([
    [null, 'Not rated'],
    [4, '4 out of 5'],
  ])('formats %j', (rating, expected) => {
    expect(formatRating(rating)).toBe(expected);
  });
});

describe('sourceLabel', () => {
  it.each([
    ['A book', 'https://example.com/soup', 'A book'],
    ['  A book  ', null, 'A book'],
    [null, 'https://www.example.com/soup', 'example.com'],
    ['', 'https://example.com/soup', 'example.com'],
    [null, 'not a url', 'not a url'],
    [null, null, null],
    ['', '  ', null],
  ])('labels %j and %j', (name, url, expected) => {
    expect(sourceLabel(name, url)).toBe(expected);
  });
});

describe('isWebAddress', () => {
  it.each([
    'https://recipes.example/soup',
    'http://recipes.example/soup',
    'HTTPS://recipes.example/soup',
    'https://recipes.example/?a=1#top',
  ])('allows %s', (value) => {
    expect(isWebAddress(value)).toBe(true);
  });

  it.each([
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    ' javascript:alert(1)',
    'java\nscript:alert(1)',
    'java\tscript:alert(1)',
    'javascript://recipes.example/%0aalert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    'ftp://recipes.example/',
    '//recipes.example/soup',
    '/recipes/soup',
    'recipes.example/soup',
    ' https://recipes.example/soup',
    'https://recipes.example/soup ',
    '',
    'not a url',
  ])('refuses a stored address of %j', (value) => {
    expect(isWebAddress(value)).toBe(false);
  });
});
