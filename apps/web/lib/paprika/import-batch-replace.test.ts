import { buildCatalogIndex, type PaprikaFields } from '@beryl/core';
import { describe, expect, it, vi } from 'vitest';
import type { ExistingRecipe } from '../recipes/import/replace';
import { mergeForReplace } from '../recipes/import/replace';
import type { RecipeInput } from '../recipes/validate';
import { KnownRecipes } from './dedupe';
import { importPaprikaBatch, type ImportDeps } from './import-batch';
import type { PaprikaBatch } from './schema';

// A small fake of the server: saved recipes in memory, saved and replaced the
// way save_recipe does for the fields these tests look at.

interface Row extends ExistingRecipe {
  steps: string;
  ingredients: string;
}

const fields = (over: Partial<PaprikaFields> = {}): PaprikaFields => ({
  name: 'Soup',
  ingredients: '1 cup water\n2 carrots',
  directions: '1. Boil.',
  notes: 'From Paprika',
  description: null,
  servings: '4',
  prep_time: '5 min',
  cook_time: '10 min',
  total_time: null,
  source: 'Example Kitchen',
  source_url: 'https://recipes.example/soup',
  categories: ['Dinner', 'Weeknight'],
  ...over,
});

const batch = (items: Array<{ fields: PaprikaFields; replaceEdited?: boolean }>): PaprikaBatch => ({
  status: 'keep',
  excludeFromFixtures: false,
  items: items.map((item, i) => ({ position: i + 1, ...item })),
});

const saved = (over: Partial<Row> = {}): Row => ({
  id: 'r1',
  title: 'Soup',
  sourceName: 'Example Kitchen',
  sourceUrl: 'https://recipes.example/soup',
  imagePath: null,
  createdAt: '2026-11-01T10:00:00Z',
  reviewedAt: null,
  notes: null,
  status: 'keep',
  role: 'either',
  unattendedMinutes: null,
  excludeFromFixtures: false,
  tags: [],
  courses: [],
  editedAt: null,
  hasLineWork: false,
  steps: 'Old method.',
  ingredients: '1 pint milk',
  ...over,
});

function server(initial: Row[], flagged = false) {
  const store = initial.map((row) => ({ ...row }));
  const replaceCalls: Array<{ id: string; rows: unknown[] }> = [];
  let next = 0;
  const deps: ImportDeps = {
    findSaved: async () =>
      new KnownRecipes(
        store.map((row) => ({
          title: row.title,
          source_name: row.sourceName,
          source_url: row.sourceUrl,
          existing: row,
        })),
      ),
    loadIndex: async () =>
      buildCatalogIndex(flagged ? [] : [{ id: 'c1', name: 'water', aliases: [] }]),
    save: async (input: RecipeInput) => {
      next += 1;
      store.push(
        saved({
          id: `new-${next}`,
          title: input.title,
          sourceName: input.sourceName,
          sourceUrl: input.sourceUrl,
          notes: input.notes,
          status: input.status,
          tags: input.tags,
          courses: input.courses,
          steps: input.steps,
          ingredients: input.ingredients,
        }),
      );
      return { ok: true, value: `new-${next}` };
    },
    replace: async (id, input, rows) => {
      replaceCalls.push({ id, rows: [...rows] });
      const row = store.find((entry) => entry.id === id)!;
      Object.assign(row, {
        title: input.title,
        sourceName: input.sourceName,
        sourceUrl: input.sourceUrl,
        notes: input.notes,
        status: input.status,
        tags: input.tags,
        courses: input.courses,
        unattendedMinutes: input.unattendedMinutes,
        steps: input.steps,
        ingredients: input.ingredients,
      });
      return { ok: true, value: id };
    },
    recordFailure: vi.fn(async () => undefined),
  };
  return { store, deps, replaceCalls };
}

describe('source data of a recipe that is already saved', () => {
  it('is kept again when the recipe is replaced, under the same recipe', async () => {
    const saveSource = vi.fn(async () => undefined);
    const { deps } = server([saved()]);
    await importPaprikaBatch(batch([{ fields: fields() }]), { ...deps, saveSource });
    expect(saveSource).toHaveBeenCalledTimes(1);
    expect(saveSource).toHaveBeenCalledWith(
      'r1',
      expect.objectContaining({ kind: 'paprika', content: expect.stringContaining('# Soup') }),
    );
  });

  it('is not touched for an edited recipe that is left alone', async () => {
    const saveSource = vi.fn(async () => undefined);
    const { deps } = server([saved({ editedAt: null, hasLineWork: true })]);
    const result = await importPaprikaBatch(batch([{ fields: fields() }]), { ...deps, saveSource });
    expect(result.kept).toBe(1);
    expect(saveSource).not.toHaveBeenCalled();
  });
});

describe('importing a recipe that is already saved', () => {
  it('replaces one that was not edited, and keeps what was added in Beryl', async () => {
    const { store, deps } = server([
      saved({
        notes: 'Less salt',
        status: 'to_try',
        tags: ['kids'],
        courses: ['main'],
        unattendedMinutes: 30,
        role: 'quick',
      }),
    ]);
    const result = await importPaprikaBatch(batch([{ fields: fields() }]), deps);
    expect(result).toMatchObject({ imported: 0, replaced: 1, kept: 0, failed: 0 });
    expect(store).toHaveLength(1);
    expect(store[0]).toMatchObject({
      id: 'r1',
      // Replaced from the file.
      steps: 'Boil.',
      ingredients: '1 cup water\n2 carrots',
      // Kept.
      notes: 'Less salt',
      status: 'to_try',
      role: 'quick',
      unattendedMinutes: 30,
      tags: ['kids', 'weeknight'],
      courses: ['main'],
    });
  });

  it.each<[string, Partial<Row>, boolean]>([
    ['a bulk import nobody has saved', { reviewedAt: null }, false],
    [
      'a link import or hand-typed recipe saved once (reviewed_at is set)',
      { createdAt: '2026-11-01T10:00:00Z', reviewedAt: '2026-11-01T10:00:00Z' },
      true,
    ],
    [
      'a hand-typed recipe saved once, with no address, matched by title',
      {
        sourceUrl: null,
        createdAt: '2026-11-01T10:00:00Z',
        reviewedAt: '2026-11-01T10:00:00Z',
      },
      true,
    ],
    ['a time that cannot be read', { reviewedAt: 'not a time' }, true],
    ['an editor save after the first', { reviewedAt: '2026-11-03T09:00:00Z' }, true],
    ['a line fixed or reported in To fix', { editedAt: null, hasLineWork: true }, true],
    [
      'an editor save and a fixed line',
      { reviewedAt: '2026-11-03T09:00:00Z', editedAt: null, hasLineWork: true },
      true,
    ],
  ])('decides edited for %s', async (_name, over, edited) => {
    const { store, deps } = server([saved(over)]);
    const result = await importPaprikaBatch(batch([{ fields: fields() }]), deps);
    if (edited) {
      expect(result).toMatchObject({ replaced: 0, kept: 1 });
      expect(result.asked).toEqual([{ position: 1, recipeId: 'r1', title: 'Soup' }]);
      expect(store[0]).toMatchObject({ steps: 'Old method.', ingredients: '1 pint milk' });
    } else {
      expect(result).toMatchObject({ replaced: 1, kept: 0, asked: [] });
      expect(store[0]).toMatchObject({ steps: 'Boil.' });
    }
  });

  it.each<[string, Partial<Row>]>([
    ['another address, same title and source', { sourceUrl: 'https://other.example/soup' }],
    [
      'another address, hand-typed once',
      {
        sourceUrl: 'https://other.example/soup',
        createdAt: '2026-11-01T10:00:00Z',
        reviewedAt: '2026-11-01T10:00:00Z',
      },
    ],
  ])('adds a new recipe, and leaves the saved one, for %s', async (_name, over) => {
    const { store, deps, replaceCalls } = server([saved(over)]);
    const result = await importPaprikaBatch(batch([{ fields: fields() }]), deps);
    expect(result).toMatchObject({ imported: 1, replaced: 0, kept: 0, skipped: 0 });
    expect(replaceCalls).toEqual([]);
    expect(store).toHaveLength(2);
    expect(store[0]).toMatchObject({ steps: 'Old method.' });
  });

  it('counts a replace that finds the same values as unchanged', async () => {
    const { deps } = server([saved()]);
    deps.replace = async (id) => ({ ok: true, value: id, unchanged: true });
    const result = await importPaprikaBatch(batch([{ fields: fields() }]), deps);
    expect(result).toMatchObject({ replaced: 0, unchanged: 1, failed: 0 });
  });

  it('replaces an edited recipe when the person chose Replace', async () => {
    const { store, deps } = server([saved({ editedAt: null, hasLineWork: true, notes: 'Mine' })]);
    const result = await importPaprikaBatch(
      batch([{ fields: fields(), replaceEdited: true }]),
      deps,
    );
    expect(result).toMatchObject({ replaced: 1, kept: 0, asked: [] });
    expect(store[0]).toMatchObject({ steps: 'Boil.', notes: 'Mine' });
  });

  it('keeps an edited recipe without chosen replace, even beside others', async () => {
    const { deps, replaceCalls } = server([saved({ editedAt: null, hasLineWork: true })]);
    await importPaprikaBatch(
      batch([{ fields: fields() }, { fields: fields({ name: 'Toast', source_url: null }) }]),
      deps,
    );
    expect(replaceCalls).toEqual([]);
  });

  it.each<[string, Partial<Row>, boolean]>([
    ['has no picture', { imagePath: null }, true],
    ['already has a picture', { imagePath: 'r1/abcdef0123456789.webp' }, false],
  ])('asks for a picture only when a replaced recipe %s', async (_name, over, wanted) => {
    const { deps } = server([saved(over)]);
    const result = await importPaprikaBatch(batch([{ fields: fields() }]), deps);
    expect(result.photos).toEqual(wanted ? [{ position: 1, recipeId: 'r1' }] : []);
  });

  it('asks for a picture for a new recipe', async () => {
    const { deps } = server([]);
    const result = await importPaprikaBatch(batch([{ fields: fields() }]), deps);
    expect(result).toMatchObject({ imported: 1, photos: [{ position: 1, recipeId: 'new-1' }] });
  });

  it('writes lines read with the current catalog, so To fix is refreshed', async () => {
    // The database test checks that the old lines go. Here: the new lines are the file's, read now.
    const { deps, replaceCalls } = server([saved()]);
    const result = await importPaprikaBatch(batch([{ fields: fields() }]), deps);
    expect(replaceCalls).toHaveLength(1);
    const rows = replaceCalls[0]!.rows as Array<{
      original_text: string;
      canonical_ingredient_id: string | null;
    }>;
    expect(rows.map((row) => row.original_text)).toEqual(['1 cup water', '2 carrots']);
    expect(rows[0]!.canonical_ingredient_id).toBe('c1');
    expect(result.needCheck).toBe(1);
  });

  it('counts a failed replace as failed and leaves the recipe', async () => {
    const { store, deps } = server([saved()]);
    deps.replace = async () => ({ ok: false, message: 'no' });
    const result = await importPaprikaBatch(batch([{ fields: fields() }]), deps);
    expect(result).toMatchObject({ replaced: 0, failed: 1 });
    expect(store[0]).toMatchObject({ steps: 'Old method.' });
  });

  it.each<[string, Row[]]>([
    [
      'two saved recipes have the same title and source',
      [saved({ id: 'a', sourceUrl: null }), saved({ id: 'b', sourceUrl: null })],
    ],
  ])('skips when %s', async (_name, rows) => {
    const { deps, replaceCalls } = server(rows);
    const result = await importPaprikaBatch(
      batch([{ fields: fields({ source_url: null }) }]),
      deps,
    );
    expect(result).toMatchObject({ replaced: 0, skipped: 1 });
    expect(replaceCalls).toEqual([]);
  });

  it('running the same file twice changes nothing the second time', async () => {
    const { store, deps } = server([
      saved({ id: 'old', title: 'Stew', sourceUrl: null, notes: 'Mine' }),
    ]);
    const file = batch([
      { fields: fields() },
      { fields: fields({ name: 'Stew', source_url: null }) },
      { fields: fields({ name: 'Toast', source_url: null }) },
    ]);
    const first = await importPaprikaBatch(file, deps);
    expect(first).toMatchObject({ imported: 2, replaced: 1 });
    const afterFirst = structuredClone(store);

    const second = await importPaprikaBatch(file, deps);
    expect(second).toMatchObject({ imported: 0, replaced: 3, kept: 0, failed: 0 });
    expect(store).toEqual(afterFirst);
  });

  it('merges the way the rules say, for the same input', () => {
    const existing = saved({ notes: '  ', tags: ['a'], courses: ['side'] });
    const merged = mergeForReplace(existing, {
      title: 'T',
      sourceName: null,
      sourceUrl: null,
      servings: null,
      activeMinutes: null,
      unattendedMinutes: null,
      role: 'either',
      status: 'keep',
      notes: 'Imported note',
      ingredients: '1 egg',
      steps: 'Cook.',
      tags: ['b', 'a'],
      courses: ['dessert'],
      excludeFromFixtures: false,
    });
    expect(merged).toMatchObject({
      notes: 'Imported note',
      tags: ['a', 'b'],
      courses: ['side', 'dessert'],
    });
  });
});
