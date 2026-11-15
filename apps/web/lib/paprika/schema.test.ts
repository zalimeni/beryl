import { PAPRIKA_FIELD_MAX } from '@beryl/core';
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
};
const good = { status: 'keep', excludeFromFixtures: false, items: [{ position: 1, fields }] };

describe('parsePaprikaBatch', () => {
  it('accepts a batch', () => {
    expect(parsePaprikaBatch(good)).toEqual(good);
    expect(
      parsePaprikaBatch({ ...good, status: 'to_try', excludeFromFixtures: true }),
    ).not.toBeNull();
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
});
