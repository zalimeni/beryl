import { describe, expect, it } from 'vitest';
import { buildCatalogIndex } from '@beryl/core';
import { partsOf, planRematch, readCursor, rematchMessage, type StoredLine } from './rematch';

const ONION = '11111111-1111-4111-8111-111111111111';
const index = buildCatalogIndex([{ id: ONION, name: 'onion', aliases: ['yellow onion'] }]);

function line(over: Partial<StoredLine>): StoredLine {
  return {
    id: 'l1',
    original_text: '1 onion',
    item: null,
    flag_only_unmatched: false,
    needs_review: true,
    ...over,
  };
}

describe('planRematch', () => {
  it.each([
    [
      'an old line with no item gets the ingredient and loses its flag',
      line({}),
      false,
      ONION,
      false,
    ],
    [
      'a wording that is an alias matches',
      line({ original_text: '2 yellow onions' }),
      false,
      ONION,
      false,
    ],
    ['a reported line is matched but stays flagged', line({}), true, ONION, true],
    [
      'a line that was not flagged is not newly flagged',
      line({ needs_review: false }),
      false,
      ONION,
      false,
    ],
  ])('%s', (_name, stored, reported, id, flagged) => {
    const update = planRematch(stored, index, reported);
    expect(update).toMatchObject({
      canonical_ingredient_id: id,
      item: expect.any(String),
      needs_review: flagged,
    });
  });

  it('fills the item of an unmatched line and marks the flag as only unmatched', () => {
    const update = planRematch(line({ original_text: '2 cups sumac' }), index, false);
    expect(update).toEqual({
      item: 'sumac',
      canonical_ingredient_id: null,
      flag_only_unmatched: true,
      needs_review: true,
    });
  });

  it('returns null when nothing would change', () => {
    const stored = line({
      original_text: '2 cups sumac',
      item: 'sumac',
      flag_only_unmatched: true,
    });
    expect(planRematch(stored, index, false)).toBeNull();
  });

  it('keeps the flag when another reason is left', () => {
    const update = planRematch(line({ original_text: '1 lg. onion' }), index, false);
    expect(update?.needs_review).toBe(true);
  });
});

describe('planRematch: component lines', () => {
  const parts = partsOf(['sauce', null]);

  it.each(['all of the sauce', 'the sauce mixture', 'sauce (see below)'])(
    'clears the old flag on "%s"',
    (text) => {
      const stored = line({ original_text: text, item: null });
      expect(planRematch(stored, index, false, parts)).toMatchObject({
        canonical_ingredient_id: null,
        flag_only_unmatched: false,
        needs_review: false,
      });
    },
  );

  it('keeps the flag when a person reported the line', () => {
    const update = planRematch(line({ original_text: 'all of the sauce' }), index, true, parts);
    expect(update?.needs_review ?? true).toBe(true);
  });

  it('keeps the flag without the section heading', () => {
    const update = planRematch(line({ original_text: 'all of the sauce' }), index, false);
    expect(update?.needs_review ?? true).toBe(true);
  });

  it('does not clear "soy sauce"', () => {
    const update = planRematch(line({ original_text: '2 tbsp soy sauce' }), index, false, parts);
    expect(update?.needs_review ?? true).toBe(true);
  });
});

describe('rematchMessage', () => {
  it.each([
    [{ read: 0, matched: 0, remaining: 0 }, 'No unmatched lines to look at.'],
    [{ read: 5, matched: 1, remaining: 0 }, 'Matched 1 line out of 5 lines checked.'],
    [
      { read: 100, matched: 12, remaining: 40 },
      'Matched 12 lines out of 100 lines checked. 40 lines left to check. Press the button again to carry on.',
    ],
  ])('%j', (totals, expected) => {
    expect(rematchMessage(totals)).toBe(expected);
  });
});

describe('readCursor', () => {
  it.each([
    [null, null],
    ['', null],
    [ONION, ONION],
    ['not-an-id', undefined],
    ["'; drop table x", undefined],
  ])('%j gives %j', (raw, expected) => {
    expect(readCursor(raw)).toBe(expected);
  });
});
