import { describe, expect, it } from 'vitest';
import {
  buildGroceryDraft,
  formatLineTitle,
  type GroceryBuyAs,
  type OpenLineInput,
  type RecipeLineInput,
} from './combine';
import {
  asWrittenTitle,
  batchSuffix,
  buildAsWrittenEntries,
  buildSendEntries,
  cutText,
  groupId,
  mergeSendAmounts,
  parseStoredAmounts,
  type GroupChoice,
  type OpenLineWithText,
} from './merge-send';

let pos = 0;
function line(o: Partial<RecipeLineInput> = {}): RecipeLineInput {
  return {
    recipeId: 'r1',
    recipeTitle: 'Chilli',
    position: pos++,
    canonicalIngredientId: 'ing-onion',
    ingredientName: 'onion',
    item: 'onion',
    originalText: 'x',
    quantity: 1,
    quantityMax: null,
    unit: null,
    buyAs: 'measured',
    lineBuyAs: null,
    reviewReason: null,
    ...o,
  };
}
const open = (o: Partial<OpenLineWithText> = {}): OpenLineWithText => ({
  id: 'o1',
  status: 'pending',
  canonicalIngredientId: 'ing-onion',
  itemNorm: 'onion',
  buyAs: 'measured',
  amounts: [{ quantity: 3, unit: null }],
  amountText: '3',
  ...o,
});

describe('mergeSendAmounts', () => {
  const group = (lines: RecipeLineInput[]) => buildGroceryDraft(lines, [])[0]!;

  it.each([
    [
      'adds a bare count to the open line (3 + 2)',
      open(),
      [line({ quantity: 2 })],
      null,
      { amounts: [{ quantity: 5, unit: null }], amountText: '5' },
    ],
    [
      'adds the same unit',
      open({ amounts: [{ quantity: 200, unit: 'g' }], amountText: '200 g' }),
      [line({ quantity: 100, unit: 'g' })],
      null,
      { amounts: [{ quantity: 300, unit: 'g' }], amountText: '300 g' },
    ],
    [
      'converts g and kg',
      open({ amounts: [{ quantity: 500, unit: 'g' }], amountText: '500 g' }),
      [line({ quantity: 1, unit: 'kg' })],
      null,
      { amounts: [{ quantity: 1.5, unit: 'kg' }], amountText: '1 1/2 kg' },
    ],
    [
      'lists other units side by side',
      open({ amounts: [{ quantity: 2, unit: 'tbsp' }], amountText: '2 tbsp' }),
      [line({ quantity: 1, unit: 'tsp' })],
      null,
      {
        amounts: [
          { quantity: 2, unit: 'tbsp' },
          { quantity: 1, unit: 'tsp' },
        ],
        amountText: '2 tbsp + 1 tsp',
      },
    ],
    [
      'keeps the open amount when the group has none',
      open(),
      [line({ quantity: null })],
      null,
      { amounts: [{ quantity: 3, unit: null }], amountText: '3' },
    ],
    [
      'ignores unusable stored amounts',
      open({ amounts: [{ quantity: -1, unit: null }, 'x', null], amountText: null }),
      [line({ quantity: 2 })],
      null,
      { amounts: [{ quantity: 2, unit: null }], amountText: '2' },
    ],
    [
      'joins an edited text to the open text',
      open(),
      [line({ quantity: 2 })],
      '2 large',
      { amounts: [], amountText: '3 + 2 large' },
    ],
    [
      'joins the group text when the open line has text only',
      open({ amounts: [], amountText: '2 large' }),
      [line({ quantity: 2 })],
      null,
      { amounts: [], amountText: '2 large + 2' },
    ],
    [
      'treats an untouched text as no edit',
      open(),
      [line({ quantity: 2 })],
      '2',
      { amounts: [{ quantity: 5, unit: null }], amountText: '5' },
    ],
  ] as const)('%s', (_name, openLine, lines, edited, expected) => {
    expect(mergeSendAmounts(openLine, group([...lines]), edited)).toEqual(expected);
  });

  it.each([['no open line, the group stands alone', null, '2']] as const)(
    '%s',
    (_name, openLine, text) => {
      expect(mergeSendAmounts(openLine, group([line({ quantity: 2 })])).amountText).toBe(text);
    },
  );
});

describe('parseStoredAmounts', () => {
  it.each([
    ['not a list', 'x', []],
    ['null', null, []],
    [
      'keeps good amounts',
      [
        { quantity: 2, unit: 'g' },
        { quantity: 1, unit: null },
      ],
      [
        { quantity: 2, unit: 'g' },
        { quantity: 1, unit: null },
      ],
    ],
    [
      'drops zero and text quantities',
      [
        { quantity: 0, unit: null },
        { quantity: '2', unit: null },
      ],
      [],
    ],
    ['drops a number unit', [{ quantity: 1, unit: 4 }], []],
  ] as const)('%s', (_name, input, expected) => {
    expect(parseStoredAmounts(input)).toEqual(expected);
  });
});

describe('cutText', () => {
  it.each([
    ['short text stays', 'Milk', 200, 'Milk'],
    ['cuts to the limit', 'a'.repeat(300), 200, 'a'.repeat(200)],
    ['counts characters, not UTF-16 units', '\u{1F34E}'.repeat(250), 200, '\u{1F34E}'.repeat(200)],
    ['trims after the cut', `${'a'.repeat(199)} b`, 200, 'a'.repeat(199)],
  ] as const)('%s', (_name, input, limit, expected) => {
    expect(cutText(input, limit)).toBe(expected);
  });
});

describe('buildSendEntries', () => {
  const entriesFor = (
    lines: RecipeLineInput[],
    choices: Record<string, GroupChoice> = {},
    openLines: OpenLineWithText[] = [],
  ) => {
    const draft = buildGroceryDraft(lines, openLines as OpenLineInput[]);
    return buildSendEntries(draft, choices, openLines);
  };

  it('sends a measured group with its amount, the normalised name, and no catalog id in itemNorm', () => {
    const r = entriesFor([line({ quantity: 2, ingredientName: 'Onions', item: 'onions' })]);
    expect(r).toMatchObject({
      ok: true,
      entries: [
        {
          canonicalIngredientId: 'ing-onion',
          itemNorm: 'onion',
          title: 'Onions',
          buyAs: 'measured',
          amountText: '2',
          amounts: [{ quantity: 2, unit: null }],
          recipeIds: ['r1'],
          mergeInto: null,
        },
      ],
    });
  });

  it.each([
    ['whole has no amount', 'whole', undefined, 'Onion', null, []],
    ['pantry has no amount by default', 'pantry', undefined, 'Onion', null, []],
    [
      'pantry with "include amount" carries it',
      'pantry',
      { ticked: true, includeAmount: true, amountText: null },
      'Onion',
      '1',
      [{ quantity: 1, unit: null }],
    ],
  ] as const)('%s', (_name, kind, choice, title, text, amounts) => {
    const lines = [line({ buyAs: kind as GroceryBuyAs })];
    const draft = buildGroceryDraft(lines);
    const id = groupId(draft[0]!);
    const r = buildSendEntries(draft, {
      [id]: choice ?? { ticked: true, includeAmount: false, amountText: null },
    });
    expect(r).toMatchObject({ ok: true, entries: [{ title, amountText: text, amounts }] });
  });

  it('leaves out an unticked group, and ticks pantry only when asked', () => {
    const r = entriesFor([line({ buyAs: 'pantry' })]);
    expect(r).toEqual({ ok: true, entries: [], skippedEmpty: 0 });
  });

  it('sends an edited amount as text, with no numbers', () => {
    const draft = buildGroceryDraft([line({ quantity: 2 })]);
    const r = buildSendEntries(draft, {
      [groupId(draft[0]!)]: { ticked: true, includeAmount: false, amountText: '2 large' },
    });
    expect(r).toMatchObject({
      ok: true,
      entries: [{ title: 'Onion', amountText: '2 large', amounts: [] }],
    });
  });

  it('sends no amount when the edited text is empty', () => {
    const draft = buildGroceryDraft([line({ quantity: 2 })]);
    const r = buildSendEntries(draft, {
      [groupId(draft[0]!)]: { ticked: true, includeAmount: false, amountText: '  ' },
    });
    expect(r).toMatchObject({
      ok: true,
      entries: [{ title: 'Onion', amountText: null, amounts: [] }],
    });
  });

  it('merges into a pending line with the combined amounts (3 + 2 = 5)', () => {
    const r = entriesFor([line({ quantity: 2 })], {}, [open()]);
    expect(r).toMatchObject({
      ok: true,
      entries: [
        {
          mergeInto: 'o1',
          title: 'Onion',
          amountText: '5',
          amounts: [{ quantity: 5, unit: null }],
        },
      ],
    });
  });

  it.each([
    ['claimed', 'claimed'],
    ['on_list', 'on_list'],
  ] as const)('sends this send only, no merge, when the line is %s', (_n, status) => {
    const r = entriesFor([line({ quantity: 2 })], {}, [open({ status })]);
    expect(r).toMatchObject({
      ok: true,
      entries: [{ mergeInto: null, title: 'Onion', amountText: '2' }],
    });
  });

  it.each([
    [
      'a long title',
      { ingredientName: 'x'.repeat(300), item: 'x'.repeat(300), canonicalIngredientId: null },
    ],
    ['a long item with a catalog id', { ingredientName: 'y'.repeat(300), item: 'y'.repeat(300) }],
  ] as const)('cuts title and itemNorm to 200 characters: %s', (_n, over) => {
    const r = entriesFor([line({ buyAs: 'whole', ...over })]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect([...r.entries[0]!.title].length).toBeLessThanOrEqual(200);
    expect([...r.entries[0]!.itemNorm].length).toBeLessThanOrEqual(200);
    expect(r.entries[0]!.itemNorm.length).toBeGreaterThan(0);
  });

  it('cuts a title that is long with its amount', () => {
    const r = entriesFor([
      line({ ingredientName: 'z'.repeat(190), quantity: 1234567, unit: 'tbsp' }),
    ]);
    expect(r.ok && [...r.entries[0]!.title].length).toBeLessThanOrEqual(200);
  });

  it.each([
    ['no name at all', { ingredientName: '   ', item: '   ', canonicalIngredientId: 'ing-x' }],
  ] as const)('does not send a group with an empty name: %s', (_n, over) => {
    const r = entriesFor([line({ buyAs: 'whole', ...over })]);
    expect(r).toEqual({ ok: true, entries: [], skippedEmpty: 1 });
  });

  it('builds no draft group for a name of only spaces with no catalog row', () => {
    const draft = buildGroceryDraft([
      line({ buyAs: 'whole', ingredientName: null, item: ' ', canonicalIngredientId: null }),
    ]);
    expect(buildSendEntries(draft, {})).toEqual({ ok: true, entries: [], skippedEmpty: 0 });
  });

  it('counts a catalog group with a blank name as skipped', () => {
    const draft = buildGroceryDraft([line({ buyAs: 'whole', ingredientName: ' ', item: 'x' })]);
    draft[0]!.name = '   ';
    expect(buildSendEntries(draft, {})).toEqual({ ok: true, entries: [], skippedEmpty: 1 });
  });

  it('refuses while a ticked group is under "Not sure"', () => {
    const r = entriesFor([
      line({ buyAs: null }),
      line({ buyAs: 'whole', canonicalIngredientId: 'm', ingredientName: 'milk', item: 'milk' }),
    ]);
    expect(r).toEqual({ ok: false, reason: 'not-sure', names: ['Onion'] });
  });

  it('lets an unticked "Not sure" group stay out', () => {
    const draft = buildGroceryDraft([line({ buyAs: null })]);
    const r = buildSendEntries(draft, {
      [groupId(draft[0]!)]: { ticked: false, includeAmount: false, amountText: null },
    });
    expect(r).toEqual({ ok: true, entries: [], skippedEmpty: 0 });
  });

  it('resolves "Not sure" once a kind is set for the line', () => {
    const r = entriesFor([line({ buyAs: null, lineBuyAs: 'whole' })]);
    expect(r).toMatchObject({ ok: true, entries: [{ buyAs: 'whole' }] });
  });

  it('never sends equipment lines', () => {
    const r = entriesFor([
      line({
        buyAs: 'whole',
        reviewReason: 'equipment',
        item: 'saucepan',
        ingredientName: null,
        canonicalIngredientId: null,
      }),
      line({
        buyAs: 'whole',
        item: 'kitchen twine',
        ingredientName: null,
        canonicalIngredientId: null,
      }),
      line({ buyAs: 'whole', canonicalIngredientId: 'm', ingredientName: 'milk', item: 'milk' }),
    ]);
    expect(r).toMatchObject({ ok: true, entries: [{ title: 'Milk' }] });
  });

  it('uses the item text as itemNorm for a line with no catalog ingredient', () => {
    const r = entriesFor([
      line({
        buyAs: 'whole',
        canonicalIngredientId: null,
        ingredientName: null,
        item: 'Spring Onions',
      }),
    ]);
    expect(r).toMatchObject({
      ok: true,
      entries: [{ canonicalIngredientId: null, itemNorm: 'spring onion', title: 'Spring Onions' }],
    });
  });

  it('sends one entry for each kind when a recipe pair splits', () => {
    const r = entriesFor(
      [
        line({
          recipeId: 'a',
          recipeTitle: 'A',
          buyAs: 'pantry',
          lineBuyAs: 'pantry',
          quantity: 1,
        }),
        line({
          recipeId: 'b',
          recipeTitle: 'B',
          buyAs: 'pantry',
          lineBuyAs: 'measured',
          quantity: 2,
        }),
      ],
      { 'c:ing-onion|pantry': { ticked: true, includeAmount: false, amountText: null } },
    );
    expect(r.ok && r.entries.map((e) => [e.buyAs, e.title, e.recipeIds])).toEqual([
      ['pantry', 'Onion', ['a']],
      ['measured', 'Onion', ['b']],
    ]);
  });
});

describe('title and amount', () => {
  const ticked = { ticked: true, includeAmount: true, amountText: null };
  it.each([
    ['pantry', 'new line', false],
    ['pantry', 'merge', true],
    ['whole', 'new line', false],
    ['whole', 'merge', true],
    ['measured', 'new line', false],
    ['measured', 'merge', true],
  ] as const)('%s, %s: the title is the name and the amount shows once', (kind, _n, merge) => {
    const lines = [line({ buyAs: kind, quantity: 2, ingredientName: 'Onions', item: 'onions' })];
    const draft = buildGroceryDraft(lines, merge ? [open({ buyAs: kind })] : []);
    const r = buildSendEntries(
      draft,
      { [groupId(draft[0]!)]: ticked },
      merge ? [open({ buyAs: kind })] : [],
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const [e] = r.entries;
    expect(e!.title).toBe('Onions');
    const shown = formatLineTitle(e!.title, e!.amountText);
    expect(shown.split(' · ').length).toBe(e!.amountText ? 2 : 1);
    if (e!.amountText) expect(shown.split(e!.amountText).length).toBe(2);
  });
});

describe('flagged lines added as written (#381)', () => {
  const written = (text: string, batch: number, recipeId = 'r1') =>
    line({ originalText: text, batch, recipeId, flagged: true, quantity: null });

  it.each([
    [2, ' • x2'],
    [3, ' • x3'],
    [0.5, ' • x½'],
  ])('batch %s adds %j', (batch, suffix) => {
    expect(batchSuffix(batch)).toBe(suffix);
    expect(asWrittenTitle({ originalText: 'bunch of asparagus', batch })).toBe(
      `bunch of asparagus${suffix}`,
    );
  });

  it('sends the text with the batch as a whole item with no amount', () => {
    expect(buildAsWrittenEntries([written('bunch of asparagus', 2)])).toEqual([
      {
        canonicalIngredientId: null,
        itemNorm: 'bunch of asparagus • x2',
        title: 'bunch of asparagus • x2',
        buyAs: 'whole',
        amountText: null,
        amounts: [],
        recipeIds: ['r1'],
        mergeInto: null,
      },
    ]);
  });

  it('keeps the suffix when long text is cut to 200', () => {
    const title = asWrittenTitle({ originalText: 'a'.repeat(300), batch: 2 });
    expect(Array.from(title)).toHaveLength(200);
    expect(title.endsWith(' • x2')).toBe(true);
  });

  it('makes one entry for the same text from two recipes', () => {
    const entries = buildAsWrittenEntries([
      written('bunch of asparagus', 2, 'r1'),
      written('Bunch of  asparagus', 2, 'r2'),
    ]);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.recipeIds).toEqual(['r1', 'r2']);
  });

  it('keeps different batches apart', () => {
    expect(buildAsWrittenEntries([written('asparagus', 2), written('asparagus', 3)])).toHaveLength(
      2,
    );
  });

  it('leaves out a line with no text', () => {
    expect(buildAsWrittenEntries([written('  ', 2)])).toEqual([]);
  });
});
