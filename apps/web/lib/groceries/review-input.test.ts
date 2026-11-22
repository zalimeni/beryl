import {
  buildGroceryDraft,
  groupId,
  type OpenLineWithText,
  type RecipeLineInput,
} from '@beryl/core';
import { describe, expect, it } from 'vitest';
import { applyPicks, parseRecipeIds, parseReviewInput, planSend } from './review-input';

const A = '3f2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6b';
const B = '4f2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6b';

const line = (o: Partial<RecipeLineInput> = {}): RecipeLineInput => ({
  recipeId: A,
  recipeTitle: 'Chilli',
  position: 0,
  canonicalIngredientId: 'onion',
  ingredientName: 'onion',
  item: 'onion',
  originalText: 'x',
  quantity: 2,
  quantityMax: null,
  unit: null,
  buyAs: 'measured',
  reviewReason: null,
  ...o,
});
const open = (o: Partial<OpenLineWithText> = {}): OpenLineWithText => ({
  id: 'o1',
  status: 'pending',
  canonicalIngredientId: 'onion',
  itemNorm: 'onion',
  buyAs: 'measured',
  amounts: [{ quantity: 3, unit: null }],
  amountText: '3',
  ...o,
});

describe('parseRecipeIds', () => {
  it.each([
    ['one id', A, [A]],
    ['two ids', `${A},${B}`, [A, B]],
    ['repeats dropped', `${A},${A}`, [A]],
    ['bad ids dropped', `x,${A},`, [A]],
    ['upper case folded', A.toUpperCase(), [A]],
    ['a list value', [A, B], [A, B]],
    ['missing', undefined, []],
  ])('%s', (_n, value, expected) => {
    expect(parseRecipeIds(value)).toEqual(expected);
  });
});

describe('parseReviewInput', () => {
  const ok = { recipeIds: [A], picks: [], choices: {} };
  it.each([
    ['not an object', 'x'],
    ['no recipes', { ...ok, recipeIds: [] }],
    ['a pick for another recipe', { ...ok, picks: [{ recipeId: B, position: 0, kind: 'whole' }] }],
    ['a bad kind', { ...ok, picks: [{ recipeId: A, position: 0, kind: 'fridge' }] }],
    [
      'a bad choice',
      { ...ok, choices: { g: { ticked: 'yes', includeAmount: false, amountText: null } } },
    ],
    ['no picks list', { recipeIds: [A], choices: {} }],
  ])('refuses %s', (_n, raw) => {
    expect(parseReviewInput(raw).ok).toBe(false);
  });

  it('refuses an amount over 200 characters', () => {
    const raw = {
      ...ok,
      choices: { g: { ticked: true, includeAmount: false, amountText: 'x'.repeat(201) } },
    };
    expect(parseReviewInput(raw)).toMatchObject({
      ok: false,
      message: expect.stringContaining('200'),
    });
  });

  it('accepts a good review', () => {
    const raw = {
      recipeIds: [A],
      picks: [{ recipeId: A, position: 1, kind: 'whole' }],
      choices: { g: { ticked: true, includeAmount: false, amountText: null } },
    };
    expect(parseReviewInput(raw)).toEqual({ ok: true, value: raw });
  });
});

describe('applyPicks', () => {
  it('sets the kind on the picked line only', () => {
    const out = applyPicks(
      [line({ position: 0 }), line({ position: 1 })],
      [{ recipeId: A, position: 1, kind: 'whole' }],
    );
    expect(out.map((l) => l.lineBuyAs ?? null)).toEqual([null, 'whole']);
  });
});

describe('planSend', () => {
  const ticked = { ticked: true, includeAmount: false, amountText: null };

  it('rebuilds from the open lines it is given: a fresh pending line merges with combined amounts', () => {
    const lines = [line()];
    const id = groupId(buildGroceryDraft(lines)[0]!);
    const stale = planSend(lines, [], { picks: [], choices: { [id]: ticked } });
    const fresh = planSend(lines, [open()], { picks: [], choices: { [id]: ticked } });
    expect(stale.build).toMatchObject({
      ok: true,
      entries: [{ mergeInto: null, amountText: '2' }],
    });
    expect(fresh.build).toMatchObject({
      ok: true,
      entries: [{ mergeInto: 'o1', amountText: '5' }],
    });
  });

  it('falls back to a new line when a phone has claimed the line', () => {
    const lines = [line()];
    const id = groupId(buildGroceryDraft(lines)[0]!);
    const r = planSend(lines, [open({ status: 'claimed' })], {
      picks: [],
      choices: { [id]: ticked },
    });
    expect(r.build).toMatchObject({ ok: true, entries: [{ mergeInto: null, amountText: '2' }] });
  });

  it.each([
    [
      'a catalog group saves its kind',
      'onion',
      [{ canonicalIngredientId: 'onion', kind: 'whole' }],
    ],
    ['a line with no catalog row saves nothing', null, []],
  ])('"Not sure": %s', (_n, canon, saves) => {
    const lines = [line({ buyAs: null, canonicalIngredientId: canon })];
    const picks = [{ recipeId: A, position: 0, kind: 'whole' as const }];
    const draft = buildGroceryDraft(applyPicks(lines, picks));
    const r = planSend(lines, [], { picks, choices: { [groupId(draft[0]!)]: ticked } });
    expect(r.catalogSaves).toEqual(saves);
    expect(r.build).toMatchObject({ ok: true, entries: [{ buyAs: 'whole' }] });
  });

  it('saves no kind for a "Not sure" group that is unticked', () => {
    const lines = [line({ buyAs: null })];
    const picks = [{ recipeId: A, position: 0, kind: 'whole' as const }];
    const draft = buildGroceryDraft(applyPicks(lines, picks));
    const r = planSend(lines, [], {
      picks,
      choices: { [groupId(draft[0]!)]: { ...ticked, ticked: false } },
    });
    expect(r.catalogSaves).toEqual([]);
  });

  it('refuses a ticked "Not sure" with no pick', () => {
    const r = planSend([line({ buyAs: null })], [], { picks: [], choices: {} });
    expect(r.build).toMatchObject({ ok: false, reason: 'not-sure' });
  });
});
