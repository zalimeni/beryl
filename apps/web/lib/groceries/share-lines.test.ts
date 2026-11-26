import { describe, expect, it } from 'vitest';
import { toShareLines, type ShareQueryRow } from './share-lines';

describe('toShareLines', () => {
  it.each<[string, ShareQueryRow[], ReturnType<typeof toShareLines>]>([
    ['no rows', [], []],
    [
      'recipes and amount',
      [
        {
          id: 'a',
          title: 'Onions',
          amount_text: '3',
          grocery_queue_recipes: [{ recipes: { id: 'r1', title: 'Chilli' } }],
        },
      ],
      [{ id: 'a', title: 'Onions', amountText: '3', recipes: [{ id: 'r1', title: 'Chilli' }] }],
    ],
    [
      'a link with no readable recipe is dropped',
      [{ id: 'a', title: 'Milk', amount_text: null, grocery_queue_recipes: [{ recipes: null }] }],
      [{ id: 'a', title: 'Milk', amountText: null, recipes: [] }],
    ],
  ])('%s', (_name, rows, expected) => {
    expect(toShareLines(rows)).toEqual(expected);
  });
});
