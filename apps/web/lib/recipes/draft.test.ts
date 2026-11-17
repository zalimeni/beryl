import { describe, expect, it } from 'vitest';
import {
  clearDraft,
  DRAFT_FIELDS,
  draftIdToClear,
  draftKey,
  draftToOffer,
  parseDraft,
  readDraft,
  savedFlag,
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

describe('draftToOffer', () => {
  const missingTitle: Partial<RecipeFormValues> = { ...typed };
  delete missingTitle.title;
  it.each<[string, string | null, RecipeFormValues | null]>([
    ['no draft', null, null],
    ['an empty string', '', null],
    ['an equal draft', serializeDraft(emptyValues), null],
    ['a different draft', serializeDraft(typed), typed],
    ['corrupt JSON', '{"version":1,"values":', null],
    ['JSON that is not an object', '"hello"', null],
    ['an array', '[]', null],
    ['an unknown version', JSON.stringify({ version: 2, values: typed }), null],
    ['no values', JSON.stringify({ version: 1 }), null],
    ['a missing field', JSON.stringify({ version: 1, values: missingTitle }), null],
    [
      'a field that is not text',
      JSON.stringify({ version: 1, values: { ...typed, servings: 4 } }),
      null,
    ],
  ])('with %s', (_label, raw, expected) => {
    expect(draftToOffer(raw, emptyValues)).toEqual(expected);
  });

  it('ignores extra keys and keeps only the form fields', () => {
    const raw = JSON.stringify({ version: 1, values: { ...typed, extra: 'x' } });
    expect(parseDraft(raw)).toEqual(typed);
  });
});

describe('readDraft', () => {
  it.each<[string, DraftStorage, ReturnType<typeof readDraft>]>([
    ['empty storage', memoryStorage().storage, { ok: true, draft: null }],
    [
      'a stored draft',
      memoryStorage({ [draftKey(ID)]: serializeDraft(typed) }).storage,
      { ok: true, draft: typed },
    ],
    [
      'a draft for another recipe',
      memoryStorage({ [draftKey(null)]: serializeDraft(typed) }).storage,
      { ok: true, draft: null },
    ],
    ['storage that throws', failing, { ok: false }],
  ])('with %s', (_label, storage, expected) => {
    expect(readDraft(storage, ID, emptyValues)).toEqual(expected);
  });
});

describe('writeDraft', () => {
  it('stores values that differ, so they can be read back', () => {
    const { storage } = memoryStorage();
    expect(writeDraft(storage, null, typed, emptyValues)).toBe(true);
    expect(readDraft(storage, null, emptyValues)).toEqual({ ok: true, draft: typed });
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
