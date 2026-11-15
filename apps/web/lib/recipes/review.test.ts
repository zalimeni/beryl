import type { ReviewReason } from '@beryl/core';
import { describe, expect, it } from 'vitest';
import { describeFlag, GENERIC_REASON, REASON_PHRASES, reasonsForLine } from './review';

const ALL_REASONS: ReviewReason[] = [
  'no-item',
  'digit-in-item',
  'quantity-missing',
  'unknown-unit',
  'bad-quantity',
  'alternative',
  'multi-item',
  'compound-amount',
  'unmatched-item',
];

describe('REASON_PHRASES', () => {
  it('has a short phrase for every reason code', () => {
    expect(Object.keys(REASON_PHRASES).sort()).toEqual([...ALL_REASONS].sort());
    for (const phrase of Object.values(REASON_PHRASES)) {
      expect(phrase.length).toBeGreaterThan(5);
      expect(phrase.length).toBeLessThan(50);
    }
  });
});

describe('reasonsForLine', () => {
  const id = '20000000-0000-4000-8000-000000000001';

  it.each([
    ['2 cups flour', id, []],
    ['2 cups flour', null, ['unmatched-item']],
    ['2 tbsp butter or oil', id, ['alternative']],
    ['2 tbsp butter or oil', null, ['alternative', 'unmatched-item']],
  ])('finds the reasons for %j (match %j)', (text, canonicalId, expected) => {
    expect(reasonsForLine(text, canonicalId)).toEqual(expected);
  });
});

describe('describeFlag', () => {
  const base = { original_text: '2 tbsp butter or oil', canonical_ingredient_id: null };

  it('returns null for a line that is not flagged', () => {
    expect(describeFlag({ ...base, needs_review: false })).toBeNull();
  });

  it('joins the reasons in plain words', () => {
    expect(describeFlag({ ...base, needs_review: true })).toBe(
      'Gives more than one choice; not matched to a known ingredient',
    );
  });

  it('gives a generic note when no reason is left', () => {
    expect(
      describeFlag({
        needs_review: true,
        original_text: '2 cups flour',
        canonical_ingredient_id: '20000000-0000-4000-8000-000000000001',
      }),
    ).toBe(GENERIC_REASON);
  });
});
