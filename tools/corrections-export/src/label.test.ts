import { describe, expect, it } from 'vitest';
import { toOutcome } from './label';
import { cleanRow, type CleanRow } from './rows';
import { raw, reading, type RowSpec } from './testing';

const outcome = (spec: RowSpec) => {
  const row = cleanRow(raw(spec));
  if ('rejected' in row) throw new Error(row.rejected);
  return toOutcome(row as CleanRow);
};

describe('toOutcome', () => {
  it('confirmed_right: the parsed reading is the label, every field asserted', () => {
    expect(
      outcome({
        text: '1 (14 oz) can tomatoes',
        parsed: reading({
          quantity: 1,
          unit: 'can',
          item: 'tomatoes',
          packageSize: { quantity: 14, unit: 'oz' },
        }),
      }),
    ).toEqual({
      type: 'fixture',
      fixture: {
        raw: '1 (14 oz) can tomatoes',
        quantity: 1,
        unit: 'can',
        item: 'tomatoes',
        note: null,
        packageSize: { quantity: 14, unit: 'oz' },
        ingredient: 'flour',
        shape: 'confirmed_right',
        source: 'app',
      },
    });
  });

  it('confirmed_right with a range', () => {
    const o = outcome({ text: '2-3 cups flour', parsed: reading({ quantityMax: 3 }) });
    expect(o).toMatchObject({ type: 'fixture', fixture: { quantity: [2, 3] } });
  });

  it('fixed_reading: amounts, unit, and note from the fix; item not asserted', () => {
    const o = outcome({
      text: 'flour 2-3 cups sifted',
      kind: 'fixed_reading',
      parsed: reading({ quantity: null, unit: null, item: 'flour 2-3 cup' }),
      corrected: { quantity: 2, quantityMax: 3, unit: 'cup', note: 'sifted', ingredient: 'flour' },
    });
    expect(o).toEqual({
      type: 'fixture',
      fixture: {
        raw: 'flour 2-3 cups sifted',
        quantity: [2, 3],
        unit: 'cup',
        item: 'flour 2-3 cup',
        note: 'sifted',
        assert: ['quantity', 'unit', 'note'],
        ingredient: 'flour',
        shape: 'fixed_reading',
        source: 'app',
      },
    });
  });

  it('fixed_reading with a missing key cannot be a label', () => {
    expect(outcome({ text: '1 egg', kind: 'fixed_reading', corrected: { quantity: 1 } })).toEqual({
      type: 'invalid',
    });
  });

  it.each(['matched_ingredient', 'new_ingredient'])(
    '%s: amount and unit confirmed where unchanged, item not asserted',
    (kind) => {
      const o = outcome({
        text: '2 cups plain flour',
        kind,
        parsed: reading({ item: 'plain flour' }),
        corrected: { quantity: 2, quantityMax: null, unit: 'cup', note: null, ingredient: 'flour' },
      });
      expect(o).toMatchObject({
        type: 'fixture',
        fixture: {
          item: 'plain flour',
          ingredient: 'flour',
          assert: ['quantity', 'unit'],
          shape: kind,
        },
      });
    },
  );

  it('matched_ingredient: a changed unit is not asserted', () => {
    const o = outcome({
      text: '2 cups plain flour',
      kind: 'matched_ingredient',
      corrected: { quantity: 2, quantityMax: null, unit: 'g', note: null, ingredient: 'flour' },
    });
    expect(o).toMatchObject({ fixture: { assert: ['quantity'] } });
  });

  it('matched_ingredient with nothing left to assert goes to unlabelled', () => {
    const o = outcome({
      text: '2 cups plain flour',
      kind: 'matched_ingredient',
      corrected: { quantity: 5, quantityMax: null, unit: 'g', ingredient: 'flour' },
    });
    expect(o.type).toBe('unlabelled');
  });

  it.each(['reported_wrong', 'line_edited'])(
    '%s goes to unlabelled with what the parser read',
    (kind) => {
      expect(outcome({ text: '2 cups flour', kind })).toEqual({
        type: 'unlabelled',
        line: {
          raw: '2 cups flour',
          kind,
          parsed: {
            quantity: 2,
            quantityMax: null,
            unit: 'cup',
            item: 'flour',
            note: null,
            packageSize: null,
          },
        },
      });
    },
  );

  it('a backwards range cannot be a label', () => {
    expect(
      outcome({ text: '3-2 cups flour', parsed: reading({ quantity: 3, quantityMax: 2 }) }),
    ).toEqual({
      type: 'invalid',
    });
  });

  it('confirmed_right with no item goes to unlabelled', () => {
    expect(outcome({ text: '2 cups', parsed: reading({ item: null }) }).type).toBe('unlabelled');
  });
});
