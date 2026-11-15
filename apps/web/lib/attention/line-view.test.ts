import { describe, expect, it } from 'vitest';
import { describeLine, formatAmount, type FlaggedLine } from './line-view';

const line = (over: Partial<FlaggedLine>): FlaggedLine => ({
  id: 'l1',
  position: 0,
  original_text: '1 onion, diced',
  quantity: 1,
  quantity_max: null,
  unit: null,
  note: 'diced',
  canonical_ingredient_id: null,
  canonical_name: null,
  ...over,
});

describe('formatAmount', () => {
  it.each([
    [null, null, null],
    [2, null, '2'],
    [2, 2, '2'],
    [3, 4, '3–4'],
    [0.5, null, '0.5'],
    [0.333333, null, '0.333'],
    [1.5, 2.5, '1.5–2.5'],
  ])('%j to %j gives %j', (quantity, max, expected) => {
    expect(formatAmount(quantity, max)).toBe(expected);
  });
});

describe('describeLine', () => {
  it('lists what was read and says nothing is matched yet', () => {
    const view = describeLine(line({}));
    expect(view.item).toBe('onion');
    expect(view.fields).toEqual([
      { label: 'Amount', value: '1' },
      { label: 'Item', value: 'onion' },
      { label: 'Note', value: 'diced' },
      { label: 'Matched to', value: 'nothing yet' },
    ]);
    expect(view.reason).toBe('Not matched to a known ingredient');
  });

  it('shows the matched ingredient and the parser reason', () => {
    const view = describeLine(
      line({
        original_text: '2 tbsp honey or maple syrup',
        quantity: 2,
        unit: 'tbsp',
        note: null,
        canonical_ingredient_id: 'c1',
        canonical_name: 'honey',
      }),
    );
    expect(view.fields).toContainEqual({ label: 'Unit', value: 'tbsp' });
    expect(view.fields).toContainEqual({ label: 'Matched to', value: 'honey' });
    expect(view.reason).toBe('Gives more than one choice');
  });

  it('joins several reasons with a semicolon', () => {
    const view = describeLine(line({ original_text: '1 cup plus 2 tbsp flour or oats' }));
    expect(view.reason).toContain('; ');
  });

  it('has no item when the parser found none', () => {
    const view = describeLine(line({ original_text: '2', quantity: 2, note: null }));
    expect(view.item).toBeNull();
    expect(view.fields.some((f) => f.label === 'Item')).toBe(false);
    expect(view.reason).toContain('No ingredient name found');
  });

  it('falls back to a generic reason when none can be found any more', () => {
    const view = describeLine(
      line({ original_text: '1 onion', canonical_ingredient_id: 'c1', canonical_name: 'onion' }),
    );
    expect(view.reason).toBe('Worth a quick check');
  });
});
