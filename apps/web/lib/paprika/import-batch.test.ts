import { buildCatalogIndex, type PaprikaFields, type RecipeCourse } from '@beryl/core';
import { describe, expect, it, vi } from 'vitest';
import type { AttentionInput } from '../attention/validate';
import { validateAttentionInput } from '../attention/validate';
import type { RecipeInput } from '../recipes/validate';
import { KnownRecipes } from './dedupe';
import {
  draftToFormValues,
  importPaprikaBatch,
  MAX_ATTENTION_PER_BATCH,
  paprikaFailedItem,
  type ImportDeps,
} from './import-batch';
import type { PaprikaBatch } from './schema';

const fields = (over: Partial<PaprikaFields> = {}): PaprikaFields => ({
  name: 'Soup',
  ingredients: '1 cup water\n2 carrots',
  directions: '1. Boil.',
  notes: null,
  description: null,
  servings: '4',
  prep_time: '5 min',
  cook_time: '10 min',
  total_time: null,
  source: 'Example Kitchen',
  source_url: 'https://recipes.example/soup',
  categories: null,
  ...over,
});

const batch = (over: Partial<PaprikaBatch> = {}, ...items: PaprikaFields[]): PaprikaBatch => ({
  status: 'keep',
  excludeFromFixtures: false,
  items: items.map((entry, i) => ({ position: i + 1, fields: entry })),
  ...over,
});

function deps(over: Partial<ImportDeps> = {}) {
  const saved: RecipeInput[] = [];
  const failures: AttentionInput[] = [];
  const full: ImportDeps = {
    findSaved: vi.fn(async () => new KnownRecipes()),
    loadIndex: vi.fn(async () => buildCatalogIndex([{ id: 'c1', name: 'water', aliases: [] }])),
    save: vi.fn(async (input) => {
      saved.push(input);
      return { ok: true, value: `new-${saved.length}` } as const;
    }),
    replace: vi.fn(async (id: string) => ({ ok: true, value: id }) as const),
    recordFailure: vi.fn(async (item) => {
      failures.push(item);
    }),
    ...over,
  };
  return { full, saved, failures };
}

describe('importPaprikaBatch source data', () => {
  it('keeps the export fields as readable text for each saved recipe', async () => {
    const saveSource = vi.fn(async () => undefined);
    const { full } = deps({ saveSource });
    await importPaprikaBatch(
      batch({}, fields(), fields({ name: 'Toast', source_url: null })),
      full,
    );
    expect(saveSource).toHaveBeenCalledTimes(2);
    const [id, source] = saveSource.mock.calls[0] as unknown as [
      string,
      { kind: string; url: null; content: string },
    ];
    expect(id).toBe('new-1');
    expect(source).toMatchObject({ kind: 'paprika', url: null });
    expect(source.content).toContain('# Soup');
    expect(source.content).toContain('2 carrots');
  });

  it('keeps nothing for a recipe that failed or was skipped', async () => {
    const saveSource = vi.fn(async () => undefined);
    const { full } = deps({ saveSource });
    await importPaprikaBatch(batch({}, fields({ name: null })), full);
    expect(saveSource).not.toHaveBeenCalled();
  });

  it('still imports when keeping the source throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const saveSource = vi.fn(async () => {
      throw new Error('down');
    });
    const { full } = deps({ saveSource });
    const result = await importPaprikaBatch(batch({}, fields()), full);
    expect(result).toMatchObject({ imported: 1, failed: 0 });
  });
});

describe('importPaprikaBatch', () => {
  it('saves each recipe with the chosen status and the privacy flag', async () => {
    const { full, saved } = deps();
    const result = await importPaprikaBatch(
      batch(
        { status: 'to_try', excludeFromFixtures: true },
        fields(),
        fields({ name: 'Toast', source_url: null }),
      ),
      full,
    );
    expect(result).toMatchObject({ imported: 2, skipped: 0, failed: 0 });
    expect(saved.map((s) => [s.title, s.status, s.excludeFromFixtures])).toEqual([
      ['Soup', 'to_try', true],
      ['Toast', 'to_try', true],
    ]);
  });

  it('maps the fields as the editor expects them', async () => {
    const { full, saved } = deps();
    await importPaprikaBatch(batch({}, fields()), full);
    expect(saved[0]).toMatchObject({
      title: 'Soup',
      sourceName: 'Example Kitchen',
      sourceUrl: 'https://recipes.example/soup',
      servings: 4,
      activeMinutes: 15,
      unattendedMinutes: null,
      role: 'either',
      ingredients: '1 cup water\n2 carrots',
      steps: 'Boil.',
      excludeFromFixtures: false,
    });
  });

  it.each<[string, string[] | null, string[], number]>([
    ['no categories', null, [], 0],
    ['clean categories', ['Soup', 'Weeknight'], ['soup', 'weeknight'], 0],
    ['repeats', ['Soup', 'SOUP', ' soup '], ['soup'], 0],
    ['one that cannot be a tag', ['Soup', 'x'.repeat(41)], ['soup'], 1],
    [
      'too many',
      Array.from({ length: 22 }, (_, n) => `Group ${n}`),
      Array.from({ length: 20 }, (_, n) => `group ${n}`),
      1,
    ],
  ])('saves categories as tags with %s', async (_name, categories, tags, withWarnings) => {
    const { full, saved } = deps();
    const result = await importPaprikaBatch(batch({}, fields({ categories })), full);
    expect(result).toMatchObject({ imported: 1, failed: 0, withWarnings });
    expect(saved[0]!.tags).toEqual(tags);
  });

  it.each<[string, string[], string[], string[]]>([
    ['Dinner and a cuisine', ['Dinner', 'Italian'], ['main'], ['italian']],
    ['a course only', ['Dessert'], ['dessert'], []],
    ['two courses and a tag', ['Side dish', 'Pudding', 'Soup'], ['side', 'dessert'], ['soup']],
    ['no course', ['Soup'], [], ['soup']],
  ])('saves categories as courses with %s', async (_name, categories, courses, tags) => {
    const { full, saved } = deps();
    const result = await importPaprikaBatch(batch({}, fields({ categories })), full);
    expect(result).toMatchObject({ imported: 1, failed: 0, withWarnings: 0 });
    expect(saved[0]!.courses).toEqual(courses);
    expect(saved[0]!.tags).toEqual(tags);
  });

  it('loads the catalog once, and looks up the batch and then each new recipe', async () => {
    const { full } = deps();
    await importPaprikaBatch(
      batch(
        {},
        fields({ source_url: null }),
        fields({ name: 'B', source_url: null }),
        fields({ name: 'C', source_url: null }),
      ),
      full,
    );
    expect(full.loadIndex).toHaveBeenCalledTimes(1);
    expect(full.findSaved).toHaveBeenCalledTimes(4);
  });

  it('skips a recipe already saved by address or by title and source', async () => {
    const known = new KnownRecipes([
      { title: 'Other', source_name: null, source_url: 'https://recipes.example/soup/' },
      { title: 'toast', source_name: 'Book', source_url: null },
    ]);
    const { full, saved } = deps({ findSaved: async () => known });
    const result = await importPaprikaBatch(
      batch(
        {},
        fields(),
        fields({ name: 'Toast', source: 'book', source_url: null }),
        fields({ name: 'Stew', source_url: null }),
      ),
      full,
    );
    expect(result).toMatchObject({ imported: 1, skipped: 2 });
    expect(saved.map((s) => s.title)).toEqual(['Stew']);
  });

  it('skips a repeat inside the same batch', async () => {
    const { full, saved } = deps();
    const result = await importPaprikaBatch(batch({}, fields(), fields()), full);
    expect(result).toMatchObject({ imported: 1, skipped: 1 });
    expect(saved).toHaveLength(1);
  });

  it('running the same batch again imports nothing new', async () => {
    const known = new KnownRecipes();
    const { full } = deps({ findSaved: async () => known });
    const first = await importPaprikaBatch(
      batch({}, fields(), fields({ name: 'B', source_url: null })),
      full,
    );
    const second = await importPaprikaBatch(
      batch({}, fields(), fields({ name: 'B', source_url: null })),
      full,
    );
    expect([first.imported, second.imported, second.skipped]).toEqual([2, 0, 2]);
  });

  it('one failure does not stop the others, and is recorded without file contents', async () => {
    let calls = 0;
    const { full, failures } = deps({
      save: async () =>
        ++calls === 1
          ? { ok: false, message: 'db said: secret row text' }
          : { ok: true, value: 'new-2' },
    });
    const result = await importPaprikaBatch(
      batch({}, fields({ name: 'First' }), fields({ name: 'Second', source_url: null })),
      full,
    );
    expect(result).toMatchObject({ imported: 1, failed: 1 });
    expect(failures).toEqual([
      {
        kind: 'import_failed',
        summary: 'The Paprika recipe "First" did not import.',
        detail: { source: 'paprika', entry: 1, reason: 'save-failed' },
      },
    ]);
    expect(JSON.stringify(failures)).not.toContain('secret');
  });

  it('counts a save that throws as a failure', async () => {
    const { full } = deps({
      save: async () => {
        throw new Error('boom');
      },
    });
    expect(await importPaprikaBatch(batch({}, fields()), full)).toMatchObject({
      imported: 0,
      failed: 1,
    });
  });

  it('a failure to record does not stop the batch', async () => {
    const { full } = deps({
      save: async () => ({ ok: false, message: 'x' }),
      recordFailure: async () => {
        throw new Error('down');
      },
    });
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(
      await importPaprikaBatch(batch({}, fields(), fields({ name: 'B', source_url: null })), full),
    ).toMatchObject({ failed: 2 });
    quiet.mockRestore();
  });

  it('fails a recipe with no title, and one the browser could not read', async () => {
    const { full, failures } = deps();
    const result = await importPaprikaBatch(
      {
        status: 'keep',
        excludeFromFixtures: false,
        items: [
          { position: 1, fields: fields({ name: null }) },
          { position: 2, readError: 'corrupt' },
          { position: 3, fields: fields() },
        ],
      },
      full,
    );
    expect(result).toMatchObject({ imported: 1, failed: 2 });
    expect(failures.map((f) => f.detail)).toEqual([
      { source: 'paprika', entry: 1, reason: 'no-title' },
      { source: 'paprika', entry: 2, reason: 'file-corrupt' },
    ]);
  });

  it('does nothing else when every item is a read failure', async () => {
    const { full } = deps();
    await importPaprikaBatch(
      { status: 'keep', excludeFromFixtures: false, items: [{ position: 1, readError: 'ratio' }] },
      full,
    );
    expect(full.findSaved).not.toHaveBeenCalled();
    expect(full.loadIndex).not.toHaveBeenCalled();
  });

  it('records at most ten items for one batch but counts every failure', async () => {
    const { full, failures } = deps({ save: async () => ({ ok: false, message: 'x' }) });
    const items = Array.from({ length: 15 }, (_, i) => fields({ name: `R${i}`, source_url: null }));
    const result = await importPaprikaBatch(batch({}, ...items), full);
    expect(result.failed).toBe(15);
    expect(failures).toHaveLength(MAX_ATTENTION_PER_BATCH);
  });

  it('counts imported recipes that have flagged ingredient lines', async () => {
    const { full } = deps();
    const result = await importPaprikaBatch(
      batch(
        {},
        fields({ ingredients: '1 cup water' }),
        fields({ name: 'Odd', source_url: null, ingredients: 'some or other thing and/or more' }),
      ),
      full,
    );
    expect(result.imported).toBe(2);
    expect(result.needCheck).toBeGreaterThanOrEqual(1);
  });

  it('counts recipes whose mapping had warnings', async () => {
    const { full } = deps();
    const result = await importPaprikaBatch(batch({}, fields({ servings: null })), full);
    expect(result.withWarnings).toBe(1);
  });

  it('cleans hostile text again on the server', async () => {
    const { full, saved } = deps();
    await importPaprikaBatch(
      batch(
        {},
        fields({
          name: '<b>Bold‮</b> Soup',
          ingredients: '<script>x</script>1 cup water​',
          source_url: 'javascript:alert(1)',
        }),
      ),
      full,
    );
    expect(saved[0]?.title).toBe('Bold Soup');
    expect(saved[0]?.ingredients).toBe('x1 cup water');
    expect(saved[0]?.sourceUrl).toBeNull();
  });

  it('never sends a recipe the editor rules would refuse', async () => {
    const { full, saved } = deps();
    const many = Array.from({ length: 100 }, (_, i) => `${'x'.repeat(250)} ${i}`).join('\n');
    await importPaprikaBatch(batch({}, fields({ ingredients: many, directions: many })), full);
    expect(saved).toHaveLength(1);
  });
});

describe('draftToFormValues', () => {
  it('writes the checkbox the way the editor does', () => {
    const draft = {
      title: 'A',
      ingredients: [],
      steps: [],
      notes: null,
      servings: null,
      activeMinutes: null,
      sourceName: null,
      sourceUrl: null,
      tags: ['soup', 'slow cooker'],
      courses: ['main', 'side'] satisfies RecipeCourse[],
    };
    expect(draftToFormValues(draft, { status: 'keep', excludeFromFixtures: false })).toMatchObject({
      tags: 'soup, slow cooker',
      courses: 'main,side',
    });
    expect(draftToFormValues(draft, { status: 'keep', excludeFromFixtures: true })).toMatchObject({
      excludeFromFixtures: 'on',
      unattendedMinutes: '',
    });
    expect(
      draftToFormValues(draft, { status: 'keep', excludeFromFixtures: false }).excludeFromFixtures,
    ).toBe('');
  });
});

describe('paprikaFailedItem', () => {
  it.each([
    [paprikaFailedItem('Soup', 4, 'save-failed')],
    [paprikaFailedItem(null, 9, 'file-corrupt')],
    [paprikaFailedItem('x'.repeat(500), 1, 'no-title')],
  ])('is accepted by the attention validator', (item) => {
    expect(validateAttentionInput(item).ok).toBe(true);
  });
});

describe('batches that overlap', () => {
  it('saves each recipe once', async () => {
    const stored: { id: string; title: string }[] = [];
    const overlapping = () =>
      deps({
        findSaved: async () =>
          new KnownRecipes(
            stored.map(({ id, title }) => ({
              title,
              source_name: null,
              source_url: null,
              existing: {
                id,
                reviewedAt: null,
                editedAt: null,
                createdAt: '2026-11-01T10:00:00Z',
                hasLineWork: false,
                tags: [],
                courses: [],
                notes: null,
                status: 'keep',
                role: 'either',
                unattendedMinutes: null,
                excludeFromFixtures: false,
                imagePath: null,
                sourceName: null,
                sourceUrl: null,
                title,
              },
            })),
          ),
        save: async (input) => {
          await Promise.resolve();
          stored.push({ id: `id-${stored.length}`, title: input.title });
          return { ok: true as const, value: `id-${stored.length - 1}` };
        },
        replace: async (id) => ({ ok: true as const, value: id, unchanged: true }),
      }).full;
    const plain = (name: string) => fields({ name, source: null, source_url: null });
    const items = batch({}, plain('A'), plain('B'), plain('C'), plain('D'));
    // The second batch has looked up its recipes, and then the first, still
    // going on the server, saves all of them.
    const second = overlapping();
    const lookUp = second.findSaved;
    let first: Awaited<ReturnType<typeof importPaprikaBatch>> | null = null;
    second.findSaved = async (drafts) => {
      const found = await lookUp(drafts);
      first ??= await importPaprikaBatch(items, overlapping());
      return found;
    };
    const result = await importPaprikaBatch(items, second);
    expect(stored.map((recipe) => recipe.title)).toEqual(['A', 'B', 'C', 'D']);
    expect(first!.imported).toBe(4);
    expect(result).toMatchObject({ imported: 0, unchanged: 4 });
  });
});
