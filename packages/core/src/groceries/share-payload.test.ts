import { describe, expect, it } from 'vitest';
import { buildSharePayload, SHARE_LINES_LIMIT, type ShareLine } from './share-payload';

const line = (
  id: string,
  title: string,
  amountText: string | null,
  recipes: string[],
): ShareLine => ({
  id,
  title,
  amountText,
  recipes: recipes.map((t, i) => ({ id: `r${i}`, title: t })),
});

describe('buildSharePayload', () => {
  // title and notes match grocery_sync_pull_v2 (title || ' · ' || amount_text
  // when the amount is not empty) and grocery_format_notes, which has the same
  // text as formatLineNotes. Recipe titles go in the pull's order: cleaned
  // title in code point order, then id.
  it.each<[string, ShareLine[], unknown]>([
    ['no lines', [], { ids: [], items: [] }],
    [
      'amount and one recipe',
      [line('a', 'Onions', '3', ['Chilli'])],
      { ids: ['a'], items: [{ title: 'Onions · 3', notes: 'via Beryl · Chilli' }] },
    ],
    [
      'no amount',
      [line('a', 'Milk', null, ['Dal'])],
      { ids: ['a'], items: [{ title: 'Milk', notes: 'via Beryl · Dal' }] },
    ],
    [
      'empty amount',
      [line('a', 'Milk', '', ['Dal'])],
      { ids: ['a'], items: [{ title: 'Milk', notes: 'via Beryl · Dal' }] },
    ],
    [
      'no recipes',
      [line('a', 'Milk', null, [])],
      { ids: ['a'], items: [{ title: 'Milk', notes: 'via Beryl' }] },
    ],
    [
      'recipe titles in code point order, spaces cleaned',
      [line('a', 'Rice', '1 kg', ['dal', 'Chilli  con carne', 'Biryani'])],
      {
        ids: ['a'],
        items: [{ title: 'Rice · 1 kg', notes: 'via Beryl · Biryani, Chilli con carne, dal' }],
      },
    ],
    [
      'same title in id order',
      [
        {
          id: 'a',
          title: 'Rice',
          amountText: null,
          recipes: [
            { id: 'r2', title: 'Dal' },
            { id: 'r1', title: 'Dal' },
          ],
        },
      ],
      { ids: ['a'], items: [{ title: 'Rice', notes: 'via Beryl · Dal, Dal' }] },
    ],
    [
      'order of the lines is kept',
      [line('b', 'Salt', null, []), line('a', 'Oil', null, [])],
      {
        ids: ['b', 'a'],
        items: [
          { title: 'Salt', notes: 'via Beryl' },
          { title: 'Oil', notes: 'via Beryl' },
        ],
      },
    ],
  ])('%s', (_name, lines, expected) => {
    const out = buildSharePayload(lines);
    expect(JSON.parse(out.text)).toEqual(expected);
    expect(out.rest).toBe(0);
    expect(out.count).toBe(lines.length);
  });

  it('writes the keys in the documented order', () => {
    const out = buildSharePayload([line('a', 'Onions', '3', ['Chilli'])]);
    expect(out.text).toBe(
      '{"ids":["a"],"items":[{"title":"Onions · 3","notes":"via Beryl · Chilli"}]}',
    );
  });

  it.each([
    [0, 0, 0],
    [SHARE_LINES_LIMIT, SHARE_LINES_LIMIT, 0],
    [SHARE_LINES_LIMIT + 1, SHARE_LINES_LIMIT, 1],
    [SHARE_LINES_LIMIT + 25, SHARE_LINES_LIMIT, 25],
  ])('%i lines: takes %i, rest %i', (n, taken, rest) => {
    const lines = Array.from({ length: n }, (_, i) => line(`id${i}`, `Item ${i}`, null, []));
    const out = buildSharePayload(lines);
    const parsed = JSON.parse(out.text) as { ids: string[]; items: unknown[] };
    expect(parsed.ids).toHaveLength(taken);
    expect(parsed.items).toHaveLength(taken);
    expect(parsed.ids[0]).toBe(n > 0 ? 'id0' : undefined);
    expect(out.count).toBe(taken);
    expect(out.rest).toBe(rest);
  });
});
