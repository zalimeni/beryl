import { describe, expect, it } from 'vitest';
import {
  clearDraft,
  deletedDraftId,
  DRAFT_FIELDS,
  draftIdToClear,
  draftBaseline,
  draftKey,
  decideOnOpen,
  holdsDraftWrites,
  type OpenDecision,
  parseDraft,
  readStoredDraft,
  parseStoredDraft,
  type ReadResult,
  savedFlag,
  seedDraft,
  shouldSeedDraft,
  serializeDraft,
  writeDraft,
  type DraftStorage,
} from './draft';
import { emptyValues, FIELD_NAMES, type RecipeFormValues } from './validate';

const ID = '3f2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6b';
const typed: RecipeFormValues = { ...emptyValues, title: 'Leek soup', ingredients: '2 leeks' };

function memoryStorage(entries: Record<string, string> = {}) {
  const map = new Map(Object.entries(entries));
  const storage: DraftStorage = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
  return { map, storage };
}

const failing: DraftStorage = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('quota');
  },
  removeItem: () => {
    throw new Error('blocked');
  },
};

describe('DRAFT_FIELDS', () => {
  it('matches the form fields', () => {
    expect([...DRAFT_FIELDS].sort()).toEqual([...FIELD_NAMES].sort());
  });
});

describe('draftKey', () => {
  it.each([
    [null, 'beryl:recipe-draft:new'],
    [ID, `beryl:recipe-draft:${ID}`],
  ])('keys %s as %s', (id, key) => {
    expect(draftKey(id)).toBe(key);
  });
});

describe('parseStoredDraft', () => {
  const missingTitle: Partial<RecipeFormValues> = { ...typed };
  delete missingTitle.title;
  const v2 = (values: unknown, edited: unknown = true) =>
    JSON.stringify({ version: 2, edited, values });
  it.each<[string, string | null, boolean | null]>([
    ['no draft', null, null],
    ['an empty string', '', null],
    ['an edited draft', serializeDraft(typed), true],
    ['an unedited draft', serializeDraft(typed, false), false],
    [
      'the first format, which counts as edited',
      JSON.stringify({ version: 1, values: typed }),
      true,
    ],
    ['corrupt JSON', '{"version":2,"values":', null],
    ['JSON that is not an object', '"hello"', null],
    ['an array', '[]', null],
    ['an unknown version', JSON.stringify({ version: 3, edited: true, values: typed }), null],
    ['no values', JSON.stringify({ version: 2, edited: true }), null],
    ['no edited flag', JSON.stringify({ version: 2, values: typed }), null],
    ['an edited flag that is not a boolean', v2(typed, 'yes'), null],
    ['a missing field', v2(missingTitle), null],
    ['a field that is not text', v2({ ...typed, servings: 4 }), null],
  ])('with %s', (_label, raw, edited) => {
    expect(parseStoredDraft(raw)?.edited ?? null).toBe(edited);
  });

  it('reads a draft kept before courses existed as having none', () => {
    const before: Partial<RecipeFormValues> = { ...typed };
    delete before.courses;
    expect(parseDraft(v2(before))).toEqual({ ...typed, courses: '' });
  });

  it('reads a draft kept before buy-as overrides existed as having none', () => {
    const before: Partial<RecipeFormValues> = { ...typed };
    delete before.buyAs;
    expect(parseDraft(v2(before))).toEqual({ ...typed, buyAs: '' });
  });

  it('keeps the loaded recipe overrides for a draft that has no buyAs', () => {
    const before: Partial<RecipeFormValues> = { ...typed };
    delete before.buyAs;
    const buyAs = JSON.stringify([['garlic', 1, 'pantry']]);
    expect(parseStoredDraft(v2(before), { buyAs })?.values.buyAs).toBe(buyAs);
  });

  it('keeps the overrides when restoring an old draft through readStoredDraft', () => {
    const before: Partial<RecipeFormValues> = { ...typed };
    delete before.buyAs;
    const buyAs = JSON.stringify([['garlic', 1, 'pantry']]);
    const { storage } = memoryStorage({ [draftKey(ID)]: v2(before) });
    const read = readStoredDraft(storage, ID, { buyAs });
    expect(read).toMatchObject({ ok: true, stored: { values: { ...typed, buyAs } } });
  });

  it('does not replace a buyAs the draft has, even an empty one', () => {
    const buyAs = JSON.stringify([['garlic', 1, 'pantry']]);
    expect(parseStoredDraft(v2({ ...typed, buyAs: '' }), { buyAs })?.values.buyAs).toBe('');
  });

  it('keeps the buy-as overrides of a draft', () => {
    const buyAs = JSON.stringify([['garlic', 1, 'pantry']]);
    expect(parseDraft(serializeDraft({ ...typed, buyAs }))?.buyAs).toBe(buyAs);
  });

  it('keeps the courses of a draft', () => {
    expect(parseDraft(serializeDraft({ ...typed, courses: 'main,side' }))?.courses).toBe(
      'main,side',
    );
  });

  it('ignores extra keys and keeps only the form fields', () => {
    expect(parseDraft(v2({ ...typed, extra: 'x' }))).toEqual(typed);
  });
});

describe('readStoredDraft', () => {
  it.each<[string, DraftStorage, ReadResult]>([
    ['empty storage', memoryStorage().storage, { ok: true, stored: null }],
    [
      'a stored draft',
      memoryStorage({ [draftKey(ID)]: serializeDraft(typed) }).storage,
      { ok: true, stored: { values: typed, edited: true } },
    ],
    [
      'a draft for another recipe',
      memoryStorage({ [draftKey(null)]: serializeDraft(typed) }).storage,
      { ok: true, stored: null },
    ],
    ['storage that throws', failing, { ok: false }],
  ])('with %s', (_label, storage, expected) => {
    expect(readStoredDraft(storage, ID)).toEqual(expected);
  });
});

describe('decideOnOpen', () => {
  const importA: RecipeFormValues = { ...emptyValues, title: 'Import A', steps: 'Boil' };
  const importB: RecipeFormValues = { ...emptyValues, title: 'Import B', steps: 'Fry' };
  const stored = (values: RecipeFormValues, edited: boolean): ReadResult => ({
    ok: true,
    stored: { values, edited },
  });
  const none: ReadResult = { ok: true, stored: null };

  it.each<[string, string | null, RecipeFormValues, ReadResult, ReturnType<typeof decideOnOpen>]>([
    ['import, no draft', null, importB, none, { action: 'replace' }],
    [
      'import, seeded draft that differs',
      null,
      importB,
      stored(importA, false),
      { action: 'replace' },
    ],
    [
      'import, seeded draft that matches',
      null,
      importB,
      stored(importB, false),
      { action: 'replace' },
    ],
    ['import, edited draft that matches', null, importB, stored(importB, true), { action: 'none' }],
    [
      'import, edited draft that differs',
      null,
      importB,
      stored(importA, true),
      { action: 'ask', draft: importA },
    ],
    [
      'import, old-format draft that differs',
      null,
      importB,
      { ok: true, stored: parseStoredDraft(JSON.stringify({ version: 1, values: importA })) },
      { action: 'ask', draft: importA },
    ],
    ['import, storage fails', null, importB, { ok: false }, { action: 'unavailable' }],
    ['empty new form, no draft', null, emptyValues, none, { action: 'none' }],
    [
      'empty new form, draft',
      null,
      emptyValues,
      stored(importA, false),
      { action: 'offer', draft: importA },
    ],
    ['empty new form, storage fails', null, emptyValues, { ok: false }, { action: 'unavailable' }],
    ['edit, matching draft', ID, typed, stored(typed, true), { action: 'none' }],
    [
      'edit, differing draft',
      ID,
      typed,
      stored(importA, true),
      { action: 'offer', draft: importA },
    ],
    ['edit, no draft', ID, typed, none, { action: 'none' }],
  ])('%s', (_label, id, initial, read, expected) => {
    expect(decideOnOpen(id, initial, emptyValues, read)).toEqual(expected);
  });
});

describe('holdsDraftWrites', () => {
  it.each<{ decision: OpenDecision; holds: boolean }>([
    { decision: { action: 'offer', draft: typed }, holds: true },
    { decision: { action: 'ask', draft: typed }, holds: true },
    { decision: { action: 'none' }, holds: false },
    { decision: { action: 'replace' }, holds: false },
    { decision: { action: 'unavailable' }, holds: false },
  ])('$decision.action holds writes: $holds', ({ decision, holds }) => {
    expect(holdsDraftWrites(decision)).toBe(holds);
  });
});

describe('writeDraft', () => {
  it('stores values that differ, so they can be read back', () => {
    const { storage } = memoryStorage();
    expect(writeDraft(storage, null, typed, emptyValues)).toBe(true);
    expect(readStoredDraft(storage, null)).toEqual({
      ok: true,
      stored: { values: typed, edited: true },
    });
  });

  it('removes the draft when the values match the start again', () => {
    const { map, storage } = memoryStorage({ [draftKey(null)]: serializeDraft(typed) });
    expect(writeDraft(storage, null, emptyValues, emptyValues)).toBe(true);
    expect(map.size).toBe(0);
  });

  it.each([
    ['a write', typed],
    ['a removal', emptyValues],
  ])('reports %s that fails', (_label, values) => {
    expect(writeDraft(failing, null, values, emptyValues)).toBe(false);
  });
});

describe('clearDraft', () => {
  it('removes only that recipe’s draft', () => {
    const { map, storage } = memoryStorage({
      [draftKey(null)]: serializeDraft(typed),
      [draftKey(ID)]: serializeDraft(typed),
    });
    expect(clearDraft(storage, ID)).toBe(true);
    expect([...map.keys()]).toEqual([draftKey(null)]);
  });

  it('reports a failure', () => {
    expect(clearDraft(failing, ID)).toBe(false);
  });
});

describe('the saved flag', () => {
  it.each<[string | null, string | null]>([
    [null, null],
    [ID, ID],
  ])('round-trips the draft for %s', (formId, expected) => {
    expect(draftIdToClear(savedFlag(formId), ID)).toBe(expected);
  });

  it.each([undefined, '', 'yes', ['new']])('clears nothing for %j', (flag) => {
    expect(draftIdToClear(flag, ID)).toBeUndefined();
  });
});

describe('draftBaseline', () => {
  it.each<[string, string | null, RecipeFormValues]>([
    ['empty for a new recipe', null, emptyValues],
    ['the saved values for an edit', ID, typed],
  ])('is %s', (_name, id, expected) => {
    expect(draftBaseline(id, typed, emptyValues)).toBe(expected);
  });
});

describe('shouldSeedDraft', () => {
  it.each<[string, string | null, RecipeFormValues, boolean]>([
    ['an import into a new recipe', null, typed, true],
    ['an empty new recipe', null, emptyValues, false],
    ['an unchanged edit', ID, typed, false],
    ['an edit that starts empty', ID, emptyValues, false],
  ])('%s: %s', (_name, id, initial, expected) => {
    expect(shouldSeedDraft(id, initial, emptyValues)).toBe(expected);
  });
});

describe('seedDraft', () => {
  it('writes imported values under the new key, marked unedited', () => {
    const { map, storage } = memoryStorage();
    expect(seedDraft(storage, null, typed, emptyValues)).toBe(true);
    expect(parseStoredDraft(map.get(draftKey(null)) ?? null)).toEqual({
      values: typed,
      edited: false,
    });
  });

  it('replaces an older draft', () => {
    const older = { ...emptyValues, title: 'Older' };
    const { map, storage } = memoryStorage({ [draftKey(null)]: serializeDraft(older, true) });
    seedDraft(storage, null, typed, emptyValues);
    expect(parseStoredDraft(map.get(draftKey(null)) ?? null)?.values).toEqual(typed);
  });

  it.each<[string, string | null, RecipeFormValues]>([
    ['an empty new form', null, emptyValues],
    ['an unchanged edit', ID, typed],
  ])('writes nothing for %s', (_name, id, initial) => {
    const { map, storage } = memoryStorage();
    expect(seedDraft(storage, id, initial, emptyValues)).toBe(true);
    expect(map.size).toBe(0);
  });

  it('reports failing storage', () => {
    expect(seedDraft(failing, null, typed, emptyValues)).toBe(false);
  });
});

describe('typing marks a draft edited', () => {
  it('turns a seeded draft into an edited one', () => {
    const { map, storage } = memoryStorage();
    seedDraft(storage, null, typed, emptyValues);
    writeDraft(storage, null, { ...typed, notes: 'more salt' }, emptyValues);
    expect(parseStoredDraft(map.get(draftKey(null)) ?? null)?.edited).toBe(true);
  });
});

describe('deletedDraftId', () => {
  it.each<[unknown, string | undefined]>([
    [ID, ID],
    ['0f8fad5b-d9cb-469f-a165-70867728950e', '0f8fad5b-d9cb-469f-a165-70867728950e'],
    [undefined, undefined],
    ['', undefined],
    ['abc', undefined],
    ['../../x', undefined],
    [['0f8fad5b-d9cb-469f-a165-70867728950e'], undefined],
  ])('for %j gives %j', (value, expected) => {
    expect(deletedDraftId(value)).toBe(expected);
  });
});
