import {
  buildGroceryDraft,
  groupId,
  type OpenLineWithText,
  type RecipeLineInput,
} from '@beryl/core';
import { describe, expect, it } from 'vitest';
import { collectChoices } from './review-view';
import {
  applyBatches,
  applyPicks,
  batchParam,
  parseBatches,
  parseRecipeIds,
  parseReviewInput,
  planSend,
  MAX_CHOICES,
  MAX_PICKS,
} from './review-input';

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
    expect(parseReviewInput(raw)).toEqual({
      ok: true,
      value: { ...raw, buyInstead: [], batches: {}, asWritten: [], basket: [] },
    });
  });
});

describe('parseReviewInput basket rows', () => {
  const base = {
    recipeIds: [A],
    picks: [],
    choices: {},
  };
  const ROW = '5b2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6d';

  it('keeps the basket rows with their batch', () => {
    const out = parseReviewInput({ ...base, basket: [{ id: ROW.toUpperCase(), batch: 2 }] });
    expect(out).toMatchObject({ ok: true, value: { basket: [{ id: ROW, batch: 2 }] } });
  });

  it.each([
    ['not an array', {}],
    ['a bad id', [{ id: 'x', batch: 1 }]],
    ['a bad batch', [{ id: ROW, batch: 7 }]],
    ['a non-object', [1]],
  ])('refuses %s', (_name, basket) => {
    expect(parseReviewInput({ ...base, basket }).ok).toBe(false);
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

  it.each([
    ['ticked', true],
    ['unticked', false],
  ])('saves the kind of a "Not sure" group that is %s', (_n, tick) => {
    const lines = [line({ buyAs: null })];
    const picks = [{ recipeId: A, position: 0, kind: 'whole' as const }];
    const draft = buildGroceryDraft(applyPicks(lines, picks));
    const r = planSend(lines, [], {
      picks,
      choices: { [groupId(draft[0]!)]: { ...ticked, ticked: tick } },
    });
    expect(r.catalogSaves).toEqual([{ canonicalIngredientId: 'onion', kind: 'whole' }]);
  });

  it('saves a Pantry pick left at the default choices', () => {
    const lines = [
      line({ buyAs: null, ingredientName: 'cumin', item: 'cumin', canonicalIngredientId: 'cumin' }),
    ];
    const picks = [{ recipeId: A, position: 0, kind: 'pantry' as const }];
    const draft = buildGroceryDraft(applyPicks(lines, picks));
    const choices = collectChoices(draft, {});
    expect(choices[groupId(draft[0]!)]?.ticked).toBe(false);
    const r = planSend(lines, [], { picks, choices });
    expect(r.catalogSaves).toEqual([{ canonicalIngredientId: 'cumin', kind: 'pantry' }]);
  });

  it('refuses a ticked "Not sure" with no pick', () => {
    const r = planSend([line({ buyAs: null })], [], { picks: [], choices: {} });
    expect(r.build).toMatchObject({ ok: false, reason: 'not-sure' });
  });
});

describe('parseReviewInput bounds', () => {
  const choice = { ticked: true, includeAmount: false, amountText: null };
  const base = { recipeIds: [A], picks: [], choices: {} };

  it.each([
    [
      'picks at the limit',
      {
        picks: Array.from({ length: MAX_PICKS }, () => ({
          recipeId: A,
          position: 0,
          kind: 'whole',
        })),
      },
      true,
    ],
    [
      'picks over the limit',
      {
        picks: Array.from({ length: MAX_PICKS + 1 }, () => ({
          recipeId: A,
          position: 0,
          kind: 'whole',
        })),
      },
      false,
    ],
    [
      'choices at the limit',
      {
        choices: Object.fromEntries(
          Array.from({ length: MAX_CHOICES }, (_, i) => [`k${i}`, choice]),
        ),
      },
      true,
    ],
    [
      'choices over the limit',
      {
        choices: Object.fromEntries(
          Array.from({ length: MAX_CHOICES + 1 }, (_, i) => [`k${i}`, choice]),
        ),
      },
      false,
    ],
  ])('%s', (_n, over, ok) => {
    expect(parseReviewInput({ ...base, ...over }).ok).toBe(ok);
  });

  it('keeps a "__proto__" key as a plain key', () => {
    const raw = JSON.parse(
      `{"recipeIds":["${A}"],"picks":[],"choices":{"__proto__":{"ticked":true,"includeAmount":false,"amountText":null}}}`,
    );
    const r = parseReviewInput(raw);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Object.getPrototypeOf(r.value.choices)).toBe(Object.prototype);
    expect(Object.keys(r.value.choices)).toEqual(['__proto__']);
  });
});

describe('maps that reach the client', () => {
  // Next.js refuses a null-prototype object as a prop of a client component (#437).
  it.each([
    ['no batch', undefined],
    ['one batch', `${A}:2`],
  ])('parseBatches, %s, is a plain object', (_n, value) => {
    const out = parseBatches(value, [A, B]);
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
    expect(JSON.parse(JSON.stringify(out))).toEqual(out);
  });

  it('parseReviewInput maps are plain objects', () => {
    const r = parseReviewInput({
      recipeIds: [A],
      picks: [],
      batches: { [A]: 2 },
      choices: { x: { ticked: true, includeAmount: false, amountText: null } },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    for (const map of [r.value.batches, r.value.choices]) {
      expect(Object.getPrototypeOf(map)).toBe(Object.prototype);
      expect(JSON.parse(JSON.stringify(map))).toEqual(map);
    }
  });
});

describe('buy instead', () => {
  const A2 = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const base = { recipeIds: [A2], picks: [], choices: {} };

  it('accepts a list, and treats a missing list as empty', () => {
    const ok = parseReviewInput({ ...base, buyInstead: [{ recipeId: A2, position: 2 }] });
    expect(ok).toMatchObject({ ok: true, value: { buyInstead: [{ recipeId: A2, position: 2 }] } });
    expect(parseReviewInput(base)).toMatchObject({ ok: true, value: { buyInstead: [] } });
  });

  it.each([
    ['not a list', 'x'],
    ['another recipe', [{ recipeId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', position: 0 }]],
    ['a bad position', [{ recipeId: A2, position: 1.5 }]],
  ])('refuses %s', (_name, buyInstead) => {
    expect(parseReviewInput({ ...base, buyInstead }).ok).toBe(false);
  });
});

describe('batches (#381)', () => {
  it.each([
    ['one', `${A}:2`, { [A]: 2 }],
    ['a half', `${A}:0.5`, { [A]: 0.5 }],
    ['two', `${A}:2,${B}:4`, { [A]: 2, [B]: 4 }],
    ['batch 1 is the default', `${A}:1`, {}],
    ['a size that is not offered', `${A}:5`, {}],
    ['not a number', `${A}:x`, {}],
    ['a recipe that is not in the review', `9f2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6b:2`, {}],
    ['extra parts', `${A}:2:3`, {}],
    ['upper case id', `${A.toUpperCase()}:3`, { [A]: 3 }],
    ['missing', undefined, {}],
  ])('parses %s', (_n, value, expected) => {
    expect(parseBatches(value, [A, B])).toEqual(expected);
  });

  it('writes the address value and skips batch 1', () => {
    expect(batchParam({ [A]: 2, [B]: 1 })).toBe(`${A}:2`);
    expect(batchParam({})).toBe('');
  });

  it('sets the batch on each line from its recipe', () => {
    const out = applyBatches([line({ recipeId: A }), line({ recipeId: B })], { [A]: 2 });
    expect(out.map((l) => l.batch)).toEqual([2, 1]);
  });

  it.each([
    [{ [A]: 2 }, true],
    [{ [A]: 5 }, false],
    [{ [A]: '2' }, false],
    [{ [B]: 2 }, false],
  ])('checks batches %j: %s', (batches, ok) => {
    const raw = { recipeIds: [A], picks: [], choices: {}, batches };
    expect(parseReviewInput(raw).ok).toBe(ok);
  });

  it('checks the as-written list', () => {
    const base = { recipeIds: [A], picks: [], choices: {} };
    expect(parseReviewInput({ ...base, asWritten: [{ recipeId: A, position: 1 }] }).ok).toBe(true);
    expect(parseReviewInput({ ...base, asWritten: [{ recipeId: B, position: 1 }] }).ok).toBe(false);
    expect(parseReviewInput({ ...base, asWritten: [{ recipeId: A, position: 1.5 }] }).ok).toBe(
      false,
    );
    expect(parseReviewInput({ ...base, asWritten: 'x' }).ok).toBe(false);
  });
});

describe('planSend with a batch (#381)', () => {
  const ticked = { ticked: true, includeAmount: false, amountText: null };
  const pasta = (o: Partial<RecipeLineInput> = {}) =>
    line({
      canonicalIngredientId: 'pasta',
      ingredientName: 'pasta',
      item: 'pasta',
      quantity: 200,
      unit: 'g',
      ...o,
    });

  it('sends scaled amounts, combined across recipes', () => {
    const lines = [
      pasta({ recipeId: A, position: 0 }),
      pasta({ recipeId: B, position: 0, quantity: 300 }),
    ];
    const id = groupId(buildGroceryDraft(lines)[0]!);
    const r = planSend(lines, [], {
      picks: [],
      choices: { [id]: ticked },
      batches: { [A]: 0.5, [B]: 2 },
    });
    expect(r.build).toMatchObject({ ok: true, entries: [{ amountText: '700 g' }] });
  });

  const flagged = line({
    canonicalIngredientId: null,
    ingredientName: null,
    item: null,
    originalText: '1 bunch of asparagus',
    quantity: 1,
    buyAs: null,
    flagged: true,
  });

  it('adds a flagged line as written with the batch when chosen', () => {
    const r = planSend([flagged], [], {
      picks: [],
      choices: {},
      batches: { [A]: 2 },
      asWritten: [{ recipeId: A, position: 0 }],
    });
    expect(r.build).toMatchObject({
      ok: true,
      entries: [{ title: '1 bunch of asparagus • x2', buyAs: 'whole', recipeIds: [A] }],
    });
  });

  it('sends nothing for a flagged line that was not chosen', () => {
    const r = planSend([flagged], [], { picks: [], choices: {}, batches: { [A]: 2 } });
    expect(r.build).toMatchObject({ ok: true, entries: [] });
  });

  it('ignores an as-written choice at batch 1, where the line is not held', () => {
    const r = planSend([flagged], [], {
      picks: [],
      choices: {},
      asWritten: [{ recipeId: A, position: 0 }],
    });
    expect(r.build).toMatchObject({ ok: true, entries: [] });
  });
});
