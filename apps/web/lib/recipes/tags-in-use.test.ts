import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

let rows: { tags: string[] }[] = [];
const ranges: [number, number][] = [];

vi.mock('./db', () => {
  const builder = {
    select: () => builder,
    not: () => builder,
    order: () => builder,
    range: async (from: number, to: number) => {
      ranges.push([from, to]);
      return { data: rows.slice(from, to + 1), error: null };
    },
  };
  return { createRecipesClient: async () => ({ from: () => builder }) };
});

const { loadTagsInUse } = await import('./queries');

beforeEach(() => {
  rows = [];
  ranges.length = 0;
});

describe('loadTagsInUse', () => {
  it('lists each tag once, in alphabetical order', async () => {
    rows = [
      { tags: ['soup', 'bad title'] },
      { tags: ['weeknight', 'soup'] },
      { tags: ['bad title'] },
    ];
    expect(await loadTagsInUse()).toEqual(['bad title', 'soup', 'weeknight']);
    expect(ranges).toEqual([[0, 999]]);
  });

  it('reads past the first 1000 recipes', async () => {
    rows = [...Array.from({ length: 1000 }, () => ({ tags: ['soup'] })), { tags: ['last'] }];
    expect(await loadTagsInUse()).toEqual(['last', 'soup']);
    expect(ranges).toEqual([
      [0, 999],
      [1000, 1999],
    ]);
  });
});
