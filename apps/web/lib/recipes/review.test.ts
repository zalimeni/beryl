import type { ReviewReason } from '@beryl/core';
import { describe, expect, it } from 'vitest';
import { describeFlag, fixLinkFor, GENERIC_REASON, REASON_PHRASES, reasonsForLine } from './review';

const ALL_REASONS: ReviewReason[] = [
  'no-item',
  'digit-in-item',
  'quantity-missing',
  'unknown-unit',
  'bad-quantity',
  'alternative',
  'multi-item',
  'compound-amount',
  'leftover-words',
  'unmatched-item',
  'equipment',
  'component',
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
    // The first option is the item and the rest is the note, so no choice is flagged.
    ['2 tbsp butter or oil', id, []],
    ['2 tbsp butter or oil', null, ['unmatched-item']],
    // A word like "wilted" is left in the item, so the name may be wrong.
    ['1 cup spinach wilted', id, ['leftover-words']],
    // A lone first word may be a modifier of the second option, so a person checks it.
    ['1 tbsp honey or maple syrup', id, ['alternative']],
    ['1 tbsp honey or maple syrup', null, ['alternative', 'unmatched-item']],
    // Equipment is not a missing food, so it never reads as "not matched".
    ['1 large saucepan', null, ['equipment']],
    ['Kitchen twine, for trussing', null, ['equipment']],
    ['2 sheets rice paper', null, ['unmatched-item']],
  ])('finds the reasons for %j (match %j)', (text, canonicalId, expected) => {
    expect(reasonsForLine(text, canonicalId)).toEqual(expected);
  });
});

describe('describeFlag for equipment', () => {
  it('says the line looks like equipment', () => {
    expect(
      describeFlag({
        needs_review: true,
        original_text: 'Baking paper',
        canonical_ingredient_id: null,
      }),
    ).toBe('Looks like equipment, not food');
  });
});

describe('describeFlag', () => {
  const base = { original_text: '1 tbsp honey or maple syrup', canonical_ingredient_id: null };

  it('returns null for a line that is not flagged', () => {
    expect(describeFlag({ ...base, needs_review: false })).toBeNull();
  });

  it('joins the reasons in plain words', () => {
    expect(describeFlag({ ...base, needs_review: true })).toBe(
      'Gives more than one choice; not matched to a known ingredient',
    );
  });

  it('has nothing to say about a choice that reads cleanly, apart from the match', () => {
    expect(
      describeFlag({
        needs_review: true,
        original_text: '2 tbsp butter or oil',
        canonical_ingredient_id: null,
      }),
    ).toBe('Not matched to a known ingredient');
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

describe('fixLinkFor', () => {
  const doubtful = 'line-a';
  const wording = 'line-b';
  const toFix = new Set([doubtful]);

  it.each([
    ['a line to read', doubtful, toFix, 'to-fix'],
    ['a new wording', wording, toFix, 'new-ingredients'],
    ['a new wording when nothing is in the list', wording, new Set<string>(), 'new-ingredients'],
    ['any line when the lookup failed', wording, null, 'to-fix'],
  ])('sends %s to %s', (_label, lineId, ids, target) => {
    expect(fixLinkFor(lineId, ids).target).toBe(target);
  });

  it('says where the new-wording link goes, in plain words', () => {
    expect(fixLinkFor(wording, toFix)).toMatchObject({
      label: 'Match the ingredient',
      focus: 'ingredient',
    });
    expect(fixLinkFor(doubtful, toFix)).toMatchObject({ label: 'Fix this line', focus: null });
  });
});
