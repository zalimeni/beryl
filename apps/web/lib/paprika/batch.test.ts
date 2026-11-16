import type { PaprikaFields } from '@beryl/core';
import { describe, expect, it } from 'vitest';
import { Batcher, type BatchItem } from './batch';

const fields = (notes = ''): PaprikaFields => ({
  name: 'A',
  ingredients: null,
  directions: null,
  notes,
  description: null,
  servings: null,
  prep_time: null,
  cook_time: null,
  total_time: null,
  source: null,
  source_url: null,
  rating: null,
  categories: null,
});
const item = (position: number, notes = ''): BatchItem => ({ position, fields: fields(notes) });

function run(items: BatchItem[], maxItems: number, maxChars: number): number[][] {
  const batcher = new Batcher(maxItems, maxChars);
  const sent: BatchItem[][] = [];
  for (const entry of items) sent.push(...batcher.add(entry));
  const rest = batcher.flush();
  if (rest) sent.push(rest);
  return sent.map((batch) => batch.map((entry) => entry.position));
}

describe('Batcher', () => {
  it('ends a batch at the item limit', () => {
    expect(
      run(
        [1, 2, 3, 4, 5].map((n) => item(n)),
        2,
        1_000_000,
      ),
    ).toEqual([[1, 2], [3, 4], [5]]);
  });

  it('ends a batch before an item that would go over the size limit', () => {
    const big = 'x'.repeat(300);
    expect(run([item(1, big), item(2, big), item(3)], 15, 800)).toEqual([[1], [2, 3]]);
  });

  it('sends an item that is too big on its own', () => {
    expect(run([item(1), item(2, 'x'.repeat(5000)), item(3)], 15, 500)).toEqual([[1], [2], [3]]);
  });

  it('keeps order and loses nothing', () => {
    const all = Array.from({ length: 50 }, (_, i) => item(i + 1, 'y'.repeat(i * 10)));
    expect(run(all, 7, 900).flat()).toEqual(all.map((entry) => entry.position));
  });

  it('flushes nothing when empty', () => {
    expect(new Batcher().flush()).toBeNull();
  });

  it('counts a read failure as a small item', () => {
    expect(run([{ position: 1, readError: 'corrupt' }, item(2)], 15, 1000)).toEqual([[1, 2]]);
  });
});
