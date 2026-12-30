import { buildCatalogIndex } from '@beryl/core';
import { describe, expect, it, vi } from 'vitest';
import type { ImportOutcome } from './import-recipe';
import { replaceFromPage, REPLACE_MESSAGES, type ReplaceFromPageDeps } from './replace-from-page';
import type { ExistingRecipe } from './replace';
import { emptyValues } from '../validate';

const existing = (over: Partial<ExistingRecipe> = {}): ExistingRecipe => ({
  id: 'r1',
  title: 'Old',
  sourceName: null,
  sourceUrl: 'https://recipes.example/soup',
  imagePath: null,
  createdAt: '2026-11-01T10:00:00Z',
  reviewedAt: '2026-11-02T10:00:00Z',
  notes: 'Mine',
  status: 'keep',
  role: 'either',
  unattendedMinutes: null,
  excludeFromFixtures: false,
  tags: ['kids'],
  courses: [],
  editedAt: null,
  hasLineWork: true,
  ...over,
});

const page = (over: Partial<Extract<ImportOutcome, { ok: true }>> = {}): ImportOutcome => ({
  ok: true,
  values: { ...emptyValues, title: 'Soup', ingredients: '1 cup water', steps: 'Boil.' },
  warnings: [],
  partial: false,
  host: 'recipes.example',
  lookupUrls: ['https://recipes.example/soup'],
  imageUrl: 'https://recipes.example/soup.jpg',
  source: '# Soup',
  ...over,
});

function deps(over: Partial<ReplaceFromPageDeps> = {}) {
  const replaced: Array<{ id: string; notes: string | null; status: string; tags: string[] }> = [];
  const pictures: string[] = [];
  const full: ReplaceFromPageDeps = {
    readPage: async () => page(),
    findExisting: async () => [existing()],
    loadIndex: async () => buildCatalogIndex([{ id: 'c1', name: 'water', aliases: [] }]),
    replace: vi.fn(async (id, input) => {
      replaced.push({ id, notes: input.notes, status: input.status, tags: input.tags });
      return { ok: true, value: id } as const;
    }),
    attachPicture: async (_id, url) => {
      pictures.push(url);
    },
    ...over,
  };
  return { full, replaced, pictures };
}

describe('replaceFromPage', () => {
  it('replaces an edited recipe on request, keeping notes, status, and tags', async () => {
    const { full, replaced } = deps();
    expect(await replaceFromPage('https://recipes.example/soup', 'r1', full)).toEqual({
      ok: true,
      id: 'r1',
      source: '# Soup',
    });
    expect(replaced).toEqual([{ id: 'r1', notes: 'Mine', status: 'keep', tags: ['kids'] }]);
  });

  it.each<[string, Partial<ExistingRecipe>, boolean]>([
    ['a recipe with no picture', { imagePath: null }, true],
    ['a recipe that has one', { imagePath: 'r1/abcdef0123456789.webp' }, false],
  ])('picture rule: %s', async (_name, over, added) => {
    const { full, pictures } = deps({ findExisting: async () => [existing(over)] });
    await replaceFromPage('https://recipes.example/soup', 'r1', full);
    expect(pictures).toEqual(added ? ['https://recipes.example/soup.jpg'] : []);
  });

  it('adds no picture when the page has none', async () => {
    const { full, pictures } = deps({ readPage: async () => page({ imageUrl: null }) });
    await replaceFromPage('https://recipes.example/soup', 'r1', full);
    expect(pictures).toEqual([]);
  });

  it.each<[string, Partial<ReplaceFromPageDeps>, string]>([
    [
      'the page cannot be read',
      { readPage: async () => ({ ok: false, message: 'Nope.', reason: 'x', noRecipe: false }) },
      'Nope.',
    ],
    [
      'the page shows only a preview',
      { readPage: async () => page({ partial: true }) },
      REPLACE_MESSAGES.partial,
    ],
    [
      'the recipe is not saved with that address',
      { findExisting: async () => [existing({ id: 'other' })] },
      REPLACE_MESSAGES.noLongerSaved,
    ],
    [
      'the page does not make a valid recipe',
      { readPage: async () => page({ values: { ...emptyValues, title: '' } }) },
      REPLACE_MESSAGES.unreadable,
    ],
    [
      'the save fails',
      { replace: async () => ({ ok: false, message: 'db said no' }) },
      REPLACE_MESSAGES.failed,
    ],
  ])('changes nothing when %s', async (_name, over, message) => {
    const { full, replaced } = deps(over);
    const result = await replaceFromPage('https://recipes.example/soup', 'r1', full);
    expect(result).toEqual({ ok: false, message });
    expect(replaced).toEqual([]);
  });

  it('still replaces when the picture step throws', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { full } = deps({
      attachPicture: async () => {
        throw new Error('down');
      },
    });
    expect(await replaceFromPage('https://recipes.example/soup', 'r1', full)).toMatchObject({
      ok: true,
    });
    quiet.mockRestore();
  });
});
