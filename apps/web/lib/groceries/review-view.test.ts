import { buildGroceryDraft, groupId, type RecipeLineInput } from '@beryl/core';
import { describe, expect, it } from 'vitest';
import { collectChoices, conflictNote, pantryNeeded, sendBlockedReason } from './review-view';

const line = (o: Partial<RecipeLineInput> = {}): RecipeLineInput => ({
  recipeId: 'r1',
  recipeTitle: 'Dal',
  position: 0,
  canonicalIngredientId: 'cumin',
  ingredientName: 'cumin',
  item: 'cumin',
  originalText: 'x',
  quantity: 1,
  quantityMax: null,
  unit: 'tsp',
  buyAs: 'pantry',
  reviewReason: null,
  ...o,
});

describe('pantryNeeded', () => {
  it.each([
    ['with an amount', { name: 'Cumin', amountText: '1 tsp' }, 'Cumin, 1 tsp needed. Have it?'],
    ['with no amount', { name: 'Salt', amountText: null }, 'Salt. Have it?'],
  ])('%s', (_n, g, expected) => {
    expect(pantryNeeded(g)).toBe(expected);
  });
});

describe('conflictNote', () => {
  it('names the ingredient', () => {
    expect(conflictNote('Lemons')).toBe('Lemons: two recipes buy this differently.');
  });
});

describe('collectChoices and sendBlockedReason', () => {
  const pantry = buildGroceryDraft([line()]);
  const notSure = buildGroceryDraft([line({ buyAs: null })]);

  it.each([
    ['pantry starts unticked, no amount', pantry, {}, false, false, null],
    [
      'pantry include amount',
      pantry,
      { [groupId(pantry[0]!)]: { includeAmount: true } },
      false,
      true,
      null,
    ],
    [
      'an untouched amount text is not sent',
      pantry,
      { [groupId(pantry[0]!)]: { amountText: '1 tsp' } },
      false,
      false,
      null,
    ],
    [
      'a changed amount text is sent',
      pantry,
      { [groupId(pantry[0]!)]: { amountText: '2 tsp' } },
      false,
      false,
      '2 tsp',
    ],
  ])('%s', (_n, draft, edits, ticked, include, text) => {
    const c = collectChoices(draft, edits)[groupId(draft[0]!)];
    expect(c).toEqual({ ticked, includeAmount: include, amountText: text });
  });

  it.each([
    ['"Need it" kept: ticked', {}, true, true],
    ['"Have it" kept: unticked', {}, false, false],
    ['no kept answer: the pantry default', {}, undefined, false],
    ['the person ticks over a kept "Have it"', { ticked: true }, false, true],
    ['the person unticks over a kept "Need it"', { ticked: false }, true, false],
  ])('a stock answer: %s', (_n, edit, stockTick, expected) => {
    const id = groupId(pantry[0]!);
    const c = collectChoices(pantry, { [id]: edit }, { [id]: stockTick })[id];
    expect(c?.ticked).toBe(expected);
  });

  it.each([
    ['a ticked "Not sure" blocks the send', notSure, {}, /Pick a kind/],
    ['nothing ticked blocks the send', pantry, {}, /Tick at least one/],
    [
      'an unticked "Not sure" does not block',
      [
        ...notSure,
        ...buildGroceryDraft([
          line({
            canonicalIngredientId: 'm',
            ingredientName: 'milk',
            item: 'milk',
            buyAs: 'whole',
            position: 1,
          }),
        ]),
      ],
      { [groupId(notSure[0]!)]: { ticked: false } },
      null,
    ],
  ])('%s', (_n, draft, edits, expected) => {
    const reason = sendBlockedReason(draft, collectChoices(draft, edits));
    if (expected === null) expect(reason).toBeNull();
    else expect(reason).toMatch(expected);
  });
});
