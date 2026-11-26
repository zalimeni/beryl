import { PAPRIKA_FIELD_MAX, PAPRIKA_LIMITS } from '@beryl/core';
import { describe, expect, it } from 'vitest';
import { parsePaprikaBatch } from './schema';

const fields = {
  name: 'Soup',
  ingredients: '1 cup water',
  directions: null,
  notes: null,
  description: null,
  servings: 4,
  prep_time: '5 min',
  cook_time: null,
  total_time: null,
  source: null,
  source_url: null,
  rating: 0,
  categories: null as string[] | null,
};
const good = { status: 'keep', excludeFromFixtures: false, items: [{ position: 1, fields }] };

describe('parsePaprikaBatch', () => {
  it('accepts a batch', () => {
    expect(parsePaprikaBatch(good)).toEqual(good);
    expect(
      parsePaprikaBatch({ ...good, status: 'to_try', excludeFromFixtures: true }),
    ).not.toBeNull();
  });

  it.each([
    ['a run id', '90000000-0000-4000-8000-000000000001', true],
    ['text that is not an id', 'abc', false],
  ])('checks the run id: %s', (_label, runId, accepted) => {
    expect(parsePaprikaBatch({ ...good, runId }) !== null).toBe(accepted);
  });

  it.each<[string, string[] | null]>([
    ['no categories', null],
    ['an empty list', []],
    ['a list of text', ['Soup', 'Weeknight']],
    ['the most categories', Array.from({ length: PAPRIKA_LIMITS.rawCategories }, () => 'c')],
    ['the longest category', ['c'.repeat(PAPRIKA_LIMITS.rawCategory)]],
  ])('accepts %s', (_label, categories) => {
    const input = { ...good, items: [{ position: 1, fields: { ...fields, categories } }] };
    expect(parsePaprikaBatch(input)).toEqual(input);
  });

  it('accepts a read failure item', () => {
    const batch = { ...good, items: [{ position: 3, readError: 'corrupt' }] };
    expect(parsePaprikaBatch(batch)).toEqual(batch);
  });

  it.each([
    ['not an object', 'text'],
    ['null', null],
    ['no items', { ...good, items: [] }],
    [
      'too many items',
      { ...good, items: Array.from({ length: 21 }, (_, i) => ({ position: i + 1, fields })) },
    ],
    ['a status that is not allowed', { ...good, status: 'retired' }],
    ['a checkbox that is not a boolean', { ...good, excludeFromFixtures: 'on' }],
    ['an extra top-level key', { ...good, extra: 1 }],
    [
      'a photo field',
      { ...good, items: [{ position: 1, fields: { ...fields, photo_data: 'QUJD' } }] },
    ],
    [
      'a missing field',
      { ...good, items: [{ position: 1, fields: { ...fields, name: undefined } }] },
    ],
    [
      'a field of the wrong type',
      { ...good, items: [{ position: 1, fields: { ...fields, name: ['x'] } }] },
    ],
    [
      'text over the field limit',
      {
        ...good,
        items: [
          { position: 1, fields: { ...fields, name: 'x'.repeat(PAPRIKA_FIELD_MAX.name + 1) } },
        ],
      },
    ],
    ['a position that is not a whole number', { ...good, items: [{ position: 1.5, fields }] }],
    ['a position of zero', { ...good, items: [{ position: 0, fields }] }],
    ['an unknown read failure', { ...good, items: [{ position: 1, readError: 'whatever' }] }],
    [
      'both fields and a read failure',
      { ...good, items: [{ position: 1, fields, readError: 'corrupt' }] },
    ],
    [
      'a number that is not finite',
      { ...good, items: [{ position: 1, fields: { ...fields, rating: Number.NaN } }] },
    ],
  ])('refuses %s', (_label, input) => {
    expect(parsePaprikaBatch(input)).toBeNull();
  });

  it.each<[string, unknown]>([
    ['categories that are text', 'Soup'],
    ['a category that is not text', ['Soup', 4]],
    ['too many categories', Array.from({ length: PAPRIKA_LIMITS.rawCategories + 1 }, () => 'c')],
    ['a category over the limit', ['c'.repeat(PAPRIKA_LIMITS.rawCategory + 1)]],
    ['no categories key', undefined],
  ])('refuses %s', (_label, categories) => {
    const input = { ...good, items: [{ position: 1, fields: { ...fields, categories } }] };
    expect(parsePaprikaBatch(input)).toBeNull();
  });
});
