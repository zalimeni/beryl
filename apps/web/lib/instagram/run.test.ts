import { buildCatalogIndex, pickCollection, readInstagramExport } from '@beryl/core';
import { describe, expect, it, vi } from 'vitest';
import { emptyValues } from '../recipes/validate';
import type { AttentionInput } from '../attention/validate';
import type { ImportOutcome } from '../recipes/import/import-recipe';
import type { ExistingRecipe } from '../recipes/import/replace';
import type { FetchResult } from '@beryl/core';
import {
  INSTAGRAM_RUN_LIMITS,
  parseRunRequest,
  runInstagramImport,
  type RunReport,
  type RunDeps,
  type RunRequest,
} from './run';

// Synthetic posts only. Pages follow the meta tag shape of a public post page.

const url = (code: string) => `https://www.instagram.com/p/${code}/`;
const RECIPE = url('RECIPE0001');
const PHOTO = url('PHOTO00001');
const BROKEN = url('BROKEN0001');

const quote = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const postPage = (caption: string) =>
  `<html><head><meta property="og:description" content="${quote(
    `10 likes, 2 comments - example.cook on May 1, 2026: "${caption}". `,
  )}" /></head></html>`;

const PAGES: Record<string, FetchResult> = {
  [RECIPE]: {
    ok: true,
    finalUrl: RECIPE,
    html: postPage(
      'Weeknight dal\n\nIngredients:\n1 cup red lentils\n1 onion, chopped\n2 tsp cumin\n\nMethod:\n1. Fry the onion.\n2. Add lentils and water.',
    ),
  },
  [PHOTO]: { ok: true, finalUrl: PHOTO, html: postPage('Lovely walk today #sunday') },
  [BROKEN]: { ok: false, failure: { kind: 'http-error', status: 404 } },
};

const PIE_URL = 'https://example.test/pie';
const PIE_OUTCOME: ImportOutcome = {
  ok: true,
  values: {
    ...emptyValues,
    title: 'Apple pie',
    sourceName: 'Example Kitchen',
    sourceUrl: PIE_URL,
    status: 'to_try',
    ingredients: '4 apples\n200 g flour',
    steps: 'Bake it.',
  },
  warnings: [],
  partial: false,
  host: 'example.test',
  lookupUrls: [PIE_URL, `${PIE_URL}/`],
  imageUrl: 'https://cdn.example.test/pie.jpg',
  source: '# Apple pie',
};

function makeDeps(overrides: Partial<RunDeps> = {}) {
  const recorded: AttentionInput[] = [];
  let clock = 0;
  const deps: RunDeps = {
    findExisting: vi.fn(async () => []),
    replace: vi.fn(async () => ({ ok: true as const, value: 'recipe-1' })),
    importLinked: vi.fn(async (): Promise<ImportOutcome> => PIE_OUTCOME),
    fetchPage: vi.fn(async (link: string): Promise<FetchResult> => {
      clock += 100;
      return PAGES[link] ?? { ok: true, finalUrl: link, html: postPage('Nothing here #x') };
    }),
    loadIndex: vi.fn(async () => buildCatalogIndex([])),
    save: vi.fn(async () => ({ ok: true as const, value: 'recipe-1' })),
    hasOpenFailure: vi.fn(async () => false),
    recordFailure: vi.fn(async (item: AttentionInput) => {
      recorded.push(item);
    }),
    sleep: vi.fn(async () => undefined),
    now: () => clock,
    ...overrides,
  };
  return { deps, recorded };
}

const existing = (over: Partial<ExistingRecipe> = {}): ExistingRecipe => ({
  id: 'saved-1',
  title: 'Saved title',
  sourceName: null,
  sourceUrl: RECIPE,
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
  ...over,
});

const request = (links: string[], start = 0, replaceEdited = false): RunRequest => {
  const parsed = parseRunRequest({ links, start, replaceEdited });
  if (parsed === null) throw new Error('bad request');
  return parsed;
};

describe('runInstagramImport', () => {
  it('imports a synthetic collection of three posts', async () => {
    const pick = pickCollection(
      (() => {
        const read = readInstagramExport({
          saved_saved_collections: [
            { title: 'Collection', string_map_data: { Name: { value: 'Recipes' } } },
            ...[RECIPE, PHOTO, BROKEN].map((href) => ({
              title: 'example.cook',
              string_map_data: { Name: { href, value: 'example.cook' } },
            })),
          ],
        });
        return read.kind === 'collections' ? read.collections : [];
      })(),
      'recipes',
    );
    if (!pick.ok) throw new Error('no collection');
    const { deps, recorded } = makeDeps();

    const report = await runInstagramImport(request(pick.posts.map((p) => p.url)), deps);

    expect(report).toEqual({
      imported: [{ url: RECIPE, id: 'recipe-1', title: 'Weeknight dal', from: 'caption' }],
      noRecipe: [PHOTO],
      noRecipeByMessage: [],
      failed: [{ url: BROKEN, reason: 'http-404' }],
      replaced: 0,
      unchanged: 0,
      kept: 0,
      needCheck: 1,
      asked: [],
      unread: [],
      skipped: 0,
      nextStart: null,
      total: 3,
    });
    expect(recorded).toEqual([
      {
        kind: 'import_failed',
        summary: 'Import from an Instagram post did not finish.',
        detail: { url: BROKEN, reason: 'http-404', source: 'instagram' },
      },
    ]);
    const [input, rows] = vi.mocked(deps.save).mock.calls[0] ?? [];
    expect(input).toMatchObject({
      title: 'Weeknight dal',
      sourceUrl: RECIPE,
      sourceName: '@example.cook on Instagram',
      status: 'to_try',
      steps: 'Fry the onion.\nAdd lentils and water.',
    });
    expect(rows?.map((row) => row.original_text)).toEqual([
      '1 cup red lentils',
      '1 onion, chopped',
      '2 tsp cumin',
    ]);
    expect(deps.sleep).toHaveBeenCalledTimes(2);
    expect(deps.sleep).toHaveBeenCalledWith(INSTAGRAM_RUN_LIMITS.delayMs);
  });

  it.each<[string, FetchResult, string]>([
    [
      'a login wall',
      { ok: true, finalUrl: 'https://www.instagram.com/accounts/login/', html: '<html></html>' },
      'login-wall',
    ],
    ['a page with no caption', { ok: true, finalUrl: PHOTO, html: '<html></html>' }, 'no-caption'],
    ['a timeout', { ok: false, failure: { kind: 'timeout' } }, 'timeout'],
    [
      'a recipe mention with no list',
      { ok: true, finalUrl: PHOTO, html: postPage('Full recipe link in bio') },
      'recipe-not-parsed',
    ],
  ])('fails for %s', async (_name, page, reason) => {
    const { deps } = makeDeps({ fetchPage: async () => page });
    const report = await runInstagramImport(request([PHOTO]), deps);
    expect(report.failed).toEqual([{ url: PHOTO, reason }]);
  });

  it('counts a post that offers the recipe by message with no recipe, not as a failure', async () => {
    const DM = url('MESSAGE001');
    const { deps, recorded } = makeDeps({
      fetchPage: async () => ({
        ok: true,
        finalUrl: DM,
        html: postPage('Creamy pasta recipe! Comment RECIPE and I will send it to you in a DM'),
      }),
    });
    const report = await runInstagramImport(request([DM]), deps);
    expect(report.noRecipe).toEqual([DM]);
    expect(report.noRecipeByMessage).toEqual([DM]);
    expect(report.failed).toEqual([]);
    expect(recorded).toEqual([]);
  });

  it('records a failure once per link', async () => {
    const { deps } = makeDeps({ hasOpenFailure: async () => true });
    await runInstagramImport(request([BROKEN]), deps);
    expect(deps.recordFailure).not.toHaveBeenCalled();
  });

  describe('the caption on a failed post', () => {
    const HINT = url('HINT000001');
    const hintPage = (caption: string): FetchResult => ({
      ok: true,
      finalUrl: HINT,
      html: postPage(caption),
    });
    const CAPTION =
      'Cozy soup recipe, see the pot\nCook it slowly & enjoy [x](javascript:alert(1))';

    it('is stored in detail.caption as plain text', async () => {
      const { deps, recorded } = makeDeps({ fetchPage: async () => hintPage(CAPTION) });
      await runInstagramImport(request([HINT]), deps);
      expect(recorded).toHaveLength(1);
      expect(recorded[0]?.detail).toEqual({
        url: HINT,
        reason: 'recipe-not-parsed',
        source: 'instagram',
        caption: CAPTION,
      });
    });

    it('is cut to 5000 characters and loses hidden characters', async () => {
      const long = `recipe ${'a'.repeat(6000)}`;
      const { deps, recorded } = makeDeps({
        fetchPage: async () => hintPage(`recipe\u200b with\u202e marks\n${long}`),
      });
      await runInstagramImport(request([HINT]), deps);
      const caption = (recorded[0]?.detail as { caption: string }).caption;
      expect(caption.length).toBeLessThanOrEqual(5000);
      expect(caption).not.toMatch(/[\u200b\u202e]/);
      expect(caption.startsWith('recipe with marks')).toBe(true);
    });

    it.each([
      ['a fetch failure', BROKEN],
      ['a post with no caption', url('NOCAPTION1')],
    ])('is not stored for %s', async (_name, link) => {
      const { deps, recorded } = makeDeps({
        fetchPage: async (target) =>
          target === BROKEN
            ? PAGES[BROKEN]!
            : { ok: true, finalUrl: target, html: '<html></html>' },
      });
      await runInstagramImport(request([link]), deps);
      expect(recorded[0]?.detail).not.toHaveProperty('caption');
    });

    it('is stored when the linked page fails', async () => {
      const caption = 'Soup recipe on the blog https://example.test/soup';
      const { deps, recorded } = makeDeps({
        fetchPage: async () => hintPage(caption),
        importLinked: async () => ({ ok: false, message: 'no', noRecipe: true }) as ImportOutcome,
      });
      await runInstagramImport(request([HINT]), deps);
      expect(recorded[0]?.detail).toMatchObject({ reason: 'linked-page-no-recipe', caption });
    });

    it('is added to an open item that has none', async () => {
      const addCaptionToOpenFailure = vi.fn(async () => undefined);
      const { deps } = makeDeps({
        fetchPage: async () => hintPage(CAPTION),
        hasOpenFailure: async () => true,
        addCaptionToOpenFailure,
      });
      await runInstagramImport(request([HINT]), deps);
      expect(deps.recordFailure).not.toHaveBeenCalled();
      expect(addCaptionToOpenFailure).toHaveBeenCalledWith(HINT, CAPTION);
    });
  });

  it('keeps going when recording a failure throws', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { deps } = makeDeps({ hasOpenFailure: async () => Promise.reject(new Error('db')) });
    const report = await runInstagramImport(request([BROKEN, PHOTO]), deps);
    expect(report.noRecipe).toEqual([PHOTO]);
    error.mockRestore();
  });

  it('reads at most the run limit and says where to carry on', async () => {
    const links = Array.from({ length: 120 }, (_, i) => url(`POST${String(i).padStart(6, '0')}`));
    const { deps } = makeDeps();
    const first = await runInstagramImport(request(links), deps);
    expect(first.noRecipe.length).toBe(INSTAGRAM_RUN_LIMITS.postsPerRun);
    expect(first.nextStart).toBe(50);

    const last = await runInstagramImport(request(links, 100), makeDeps().deps);
    expect(last.noRecipe.length).toBe(20);
    expect(last.nextStart).toBeNull();
  });

  it('stops starting fetches when the time budget is spent', async () => {
    let clock = 0;
    const { deps } = makeDeps({
      now: () => clock,
      fetchPage: async (link) => {
        clock += 20_000;
        return { ok: true, finalUrl: link, html: postPage('A photo') };
      },
    });
    const links = [url('AAAAA00001'), url('AAAAA00002'), url('AAAAA00003'), url('AAAAA00004')];
    const report = await runInstagramImport(request(links), deps);
    expect(report.noRecipe.length).toBe(3);
    expect(report.nextStart).toBe(3);
  });

  it('counts a failed save as a failure', async () => {
    const { deps } = makeDeps({ save: async () => ({ ok: false, message: 'no' }) });
    const report = await runInstagramImport(request([RECIPE]), deps);
    expect(report.failed).toEqual([{ url: RECIPE, reason: 'save-failed' }]);
  });
});

describe('a caption that links to a recipe page', () => {
  const withCaption = (caption: string) =>
    makeDeps({
      fetchPage: async (link) => ({ ok: true, finalUrl: link, html: postPage(caption) }),
    });

  it('imports the one linked page, with the post kept in the notes', async () => {
    const { deps } = withCaption(`Apple pie! Recipe at ${PIE_URL} #pie`);
    const report = await runInstagramImport(request([PHOTO]), deps);
    expect(deps.importLinked).toHaveBeenCalledWith(PIE_URL);
    expect(report.failed).toEqual([]);
    expect(report.imported).toEqual([
      { url: PHOTO, id: 'recipe-1', title: 'Apple pie', from: 'linked-page' },
    ]);
    const [input] = vi.mocked(deps.save).mock.calls[0] ?? [];
    expect(input).toMatchObject({
      sourceUrl: PIE_URL,
      notes: `Saved from Instagram: ${PHOTO}`,
      status: 'to_try',
    });
  });

  it('keeps the caption and post link as the source of a caption recipe', async () => {
    const saveSource = vi.fn(async () => undefined);
    const { deps } = makeDeps({ saveSource });
    await runInstagramImport(request([RECIPE]), deps);
    expect(saveSource).toHaveBeenCalledTimes(1);
    const [id, source] = saveSource.mock.calls[0] as unknown as [
      string,
      { kind: string; url: string; content: string },
    ];
    expect(id).toBe('recipe-1');
    expect(source).toMatchObject({ kind: 'instagram', url: RECIPE });
    expect(source.content).toContain('Weeknight dal');
    expect(source.content).toContain('1 cup red lentils');
  });

  it('keeps the caption and post link when the recipe came from a linked page', async () => {
    const saveSource = vi.fn(async () => undefined);
    const { deps } = makeDeps({
      saveSource,
      fetchPage: async (link) => ({
        ok: true,
        finalUrl: link,
        html: postPage(`Apple pie! Recipe at ${PIE_URL} #pie`),
      }),
    });
    await runInstagramImport(request([PHOTO]), deps);
    const [, source] = saveSource.mock.calls[0] as unknown as [
      string,
      { url: string; content: string },
    ];
    expect(source.url).toBe(PHOTO);
    expect(source.content).toContain('Apple pie');
  });

  it('keeps a source for a replaced recipe too', async () => {
    const saveSource = vi.fn(async () => undefined);
    const { deps } = makeDeps({ saveSource, findExisting: vi.fn(async () => [existing()]) });
    await runInstagramImport(request([RECIPE]), deps);
    expect(saveSource).toHaveBeenCalledWith(
      'recipe-1',
      expect.objectContaining({ kind: 'instagram' }),
    );
  });

  it.each<[string, () => Promise<void>]>([
    ['rejects', () => Promise.reject(new Error('down'))],
    [
      'throws',
      () => {
        throw new Error('down');
      },
    ],
  ])('still imports the recipe when keeping the source %s', async (_name, saveSource) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { deps } = makeDeps({ saveSource });
    const report = await runInstagramImport(request([RECIPE]), deps);
    expect(report.imported).toHaveLength(1);
  });

  it('keeps no source for a post that failed or had no recipe', async () => {
    const saveSource = vi.fn(async () => undefined);
    const { deps } = makeDeps({ saveSource });
    await runInstagramImport(request([PHOTO, BROKEN]), deps);
    expect(saveSource).not.toHaveBeenCalled();
  });

  it('keeps the linked page picture for the saved recipe, after the save', async () => {
    const attachImage = vi.fn(async () => ({ ok: true }));
    const { deps } = makeDeps({
      attachImage,
      fetchPage: async (link) => ({
        ok: true,
        finalUrl: link,
        html: postPage(`Apple pie! Recipe at ${PIE_URL} #pie`),
      }),
    });
    await runInstagramImport(request([PHOTO]), deps);
    expect(attachImage).toHaveBeenCalledWith('recipe-1', 'https://cdn.example.test/pie.jpg');
  });

  it('still imports the recipe when the picture step throws', async () => {
    const attachImage = vi.fn(async () => {
      throw new Error('storage down');
    });
    const { deps } = makeDeps({
      attachImage,
      fetchPage: async (link) => ({
        ok: true,
        finalUrl: link,
        html: postPage(`Apple pie! Recipe at ${PIE_URL} #pie`),
      }),
    });
    const report = await runInstagramImport(request([PHOTO]), deps);
    expect(report.failed).toEqual([]);
    expect(report.imported).toHaveLength(1);
  });

  it('does not look for a picture when the page has none', async () => {
    const attachImage = vi.fn(async () => ({ ok: true }));
    const { deps } = makeDeps({
      attachImage,
      importLinked: async () => ({ ...PIE_OUTCOME, imageUrl: null }),
      fetchPage: async (link) => ({
        ok: true,
        finalUrl: link,
        html: postPage(`Apple pie! Recipe at ${PIE_URL} #pie`),
      }),
    });
    await runInstagramImport(request([PHOTO]), deps);
    expect(attachImage).not.toHaveBeenCalled();
  });

  it('replaces a linked page that is already saved, and does not add it twice', async () => {
    const { deps } = withCaption(`Full recipe at ${PIE_URL}`);
    vi.mocked(deps.findExisting)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([existing({ id: 'pie-1', sourceUrl: PIE_URL })]);
    const report = await runInstagramImport(request([PHOTO]), deps);
    expect(report.replaced).toBe(1);
    expect(report.imported).toEqual([]);
    expect(deps.save).not.toHaveBeenCalled();
    expect(deps.replace).toHaveBeenCalledWith('pie-1', expect.anything(), expect.anything());
  });

  it.each<[string, string, string]>([
    ['no link', 'Full recipe on my blog', 'recipe-not-parsed'],
    ['link in bio with no link', 'Recipe: link in bio', 'recipe-not-parsed'],
    [
      'Instagram links only',
      'Recipe in https://www.instagram.com/p/OTHER00001/',
      'recipe-not-parsed',
    ],
    ['several links', `Recipe at ${PIE_URL} or https://example.test/tart`, 'several-links'],
  ])('fails, and fetches no linked page, for %s', async (_name, caption, reason) => {
    const { deps } = withCaption(caption);
    const report = await runInstagramImport(request([PHOTO]), deps);
    expect(report.failed).toEqual([{ url: PHOTO, reason }]);
    expect(deps.importLinked).not.toHaveBeenCalled();
  });

  it('does not follow a link from a caption with no mention of a recipe', async () => {
    const { deps } = withCaption(`Shop my print at ${PIE_URL}`);
    const report = await runInstagramImport(request([PHOTO]), deps);
    expect(report.noRecipe).toEqual([PHOTO]);
    expect(deps.importLinked).not.toHaveBeenCalled();
  });

  it.each<[string, ImportOutcome, string]>([
    [
      'a page with no recipe',
      { ok: false, message: 'x', reason: 'no-recipe', noRecipe: true },
      'linked-page-no-recipe',
    ],
    [
      'a blocked page',
      { ok: false, message: 'x', reason: 'blocked', noRecipe: false },
      'linked-page-failed',
    ],
  ])('fails for %s', async (_name, outcome, reason) => {
    const { deps } = withCaption(`Recipe at ${PIE_URL}`);
    vi.mocked(deps.importLinked).mockResolvedValue(outcome);
    const report = await runInstagramImport(request([PHOTO]), deps);
    expect(report.failed).toEqual([{ url: PHOTO, reason }]);
  });

  it('fails the post when the linked import throws', async () => {
    const { deps } = withCaption(`Recipe at ${PIE_URL}`);
    vi.mocked(deps.importLinked).mockRejectedValue(new Error('boom'));
    const report = await runInstagramImport(request([PHOTO]), deps);
    expect(report.failed).toEqual([{ url: PHOTO, reason: 'linked-page-failed' }]);
  });

  it('prefers a recipe in the caption over its link', async () => {
    const { deps } = makeDeps({
      fetchPage: async (link) => ({
        ok: true,
        finalUrl: link,
        html: postPage(
          `Dal\n\nIngredients:\n1 cup lentils\n1 onion\n2 tsp cumin\n\nSee ${PIE_URL}`,
        ),
      }),
    });
    const report = await runInstagramImport(request([PHOTO]), deps);
    expect(report.imported[0]?.from).toBe('caption');
    expect(deps.importLinked).not.toHaveBeenCalled();
  });
});

describe('parseRunRequest', () => {
  it('reduces and dedupes the links', () => {
    expect(
      parseRunRequest({
        links: [`${RECIPE}?igsh=1`, 'https://instagram.com/reel/RECIPE0001', PHOTO],
        start: 1,
      }),
    ).toEqual({
      links: [
        { url: RECIPE, kind: 'p', code: 'RECIPE0001' },
        { url: PHOTO, kind: 'p', code: 'PHOTO00001' },
      ],
      start: 1,
      replaceEdited: false,
    });
  });

  it.each([
    ['a run id', '90000000-0000-4000-8000-000000000001', true],
    ['text that is not an id', 'abc', false],
    ['a number', 7, false],
  ])('checks the run id: %s', (_label, runId, accepted) => {
    const parsed = parseRunRequest({ links: [RECIPE], start: 0, runId });
    expect(parsed === null).toBe(!accepted);
    if (accepted) expect(parsed?.runId).toBe(runId);
  });

  it.each([
    ['nothing', null],
    ['no links', { links: [], start: 0 }],
    ['a link to another site', { links: ['https://example.com/p/AAAAA11111/'], start: 0 }],
    ['a private address', { links: ['https://169.254.169.254/p/AAAAA11111/'], start: 0 }],
    ['a profile link', { links: ['https://www.instagram.com/example.cook/'], start: 0 }],
    ['a number for a link', { links: [5], start: 0 }],
    ['a start past the end', { links: [RECIPE], start: 1 }],
    ['a negative start', { links: [RECIPE], start: -1 }],
    ['a fractional start', { links: [RECIPE], start: 0.5 }],
    ['too many links', { links: Array.from({ length: 5001 }, () => RECIPE), start: 0 }],
  ])('refuses %s', (_name, input) => {
    expect(parseRunRequest(input)).toBeNull();
  });
});

describe('a saved post is read again', () => {
  const EDITED = { reviewedAt: '2026-11-02T10:00:00Z' };
  const WORKED = { hasLineWork: true };

  it('replaces a recipe nobody edited, keeping its id, notes, and status', async () => {
    const { deps } = makeDeps({
      findExisting: vi.fn(async () => [existing({ notes: 'Mum liked it', status: 'keep' })]),
    });
    const report = await runInstagramImport(request([RECIPE]), deps);
    expect(report).toMatchObject({ replaced: 1, kept: 0, imported: [], unchanged: 0 });
    expect(deps.save).not.toHaveBeenCalled();
    const [id, input] = vi.mocked(deps.replace).mock.calls[0] ?? [];
    expect(id).toBe('saved-1');
    expect(input).toMatchObject({ title: 'Weeknight dal', notes: 'Mum liked it', status: 'keep' });
  });

  it('finds the saved recipe under the reel form of the link', async () => {
    const reel = 'https://www.instagram.com/reel/RECIPE0001/';
    const { deps } = makeDeps({
      findExisting: vi.fn(async () => [existing({ sourceUrl: reel })]),
    });
    const report = await runInstagramImport(request([RECIPE]), deps);
    expect(report.replaced).toBe(1);
  });

  it.each<[string, Partial<ExistingRecipe>]>([
    ['saved in the editor', EDITED],
    ['fixed in To fix', WORKED],
  ])('asks, and changes nothing, for a recipe %s', async (_name, over) => {
    const { deps } = makeDeps({ findExisting: vi.fn(async () => [existing(over)]) });
    const report = await runInstagramImport(request([RECIPE]), deps);
    expect(report).toMatchObject({
      kept: 1,
      replaced: 0,
      asked: [{ url: RECIPE, recipeId: 'saved-1', title: 'Saved title' }],
    });
    expect(deps.replace).not.toHaveBeenCalled();
    expect(deps.save).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<ExistingRecipe>]>([
    ['saved in the editor', EDITED],
    ['fixed in To fix', WORKED],
  ])('replaces a recipe %s once the person chose it', async (_name, over) => {
    const { deps } = makeDeps({ findExisting: vi.fn(async () => [existing(over)]) });
    const report = await runInstagramImport(request([RECIPE], 0, true), deps);
    expect(report).toMatchObject({ replaced: 1, kept: 0, asked: [] });
    expect(deps.replace).toHaveBeenCalledTimes(1);
  });

  it('counts a recipe that would not change as already up to date', async () => {
    const { deps } = makeDeps({
      findExisting: vi.fn(async () => [existing()]),
      replace: vi.fn(async () => ({ ok: true as const, value: 'saved-1', unchanged: true })),
    });
    const report = await runInstagramImport(request([RECIPE]), deps);
    expect(report).toMatchObject({ unchanged: 1, replaced: 0 });
  });

  it.each<[string, string | null, boolean]>([
    ['has none', null, true],
    ['has one', 'recipes/saved-1.jpg', false],
  ])('adds the linked page picture only when the recipe %s', async (_name, imagePath, added) => {
    const attachImage = vi.fn(async () => undefined);
    const { deps } = makeDeps({
      fetchPage: async (link) => ({
        ok: true,
        finalUrl: link,
        html: postPage(`Full recipe at ${PIE_URL}`),
      }),
      attachImage,
    });
    vi.mocked(deps.findExisting).mockResolvedValue([existing({ sourceUrl: PHOTO, imagePath })]);
    await runInstagramImport(request([PHOTO]), deps);
    expect(attachImage).toHaveBeenCalledTimes(added ? 1 : 0);
  });

  it('leaves a saved recipe alone, with no To fix item, when its post cannot be read', async () => {
    const { deps, recorded } = makeDeps({
      findExisting: vi.fn(async () => [existing({ sourceUrl: BROKEN })]),
    });
    const report = await runInstagramImport(request([BROKEN]), deps);
    expect(report.unread).toEqual([{ url: BROKEN, reason: 'http-404' }]);
    expect(report.failed).toEqual([]);
    expect(recorded).toEqual([]);
    expect(deps.replace).not.toHaveBeenCalled();
  });

  it('skips a post that matches two saved recipes', async () => {
    const { deps } = makeDeps({
      findExisting: vi.fn(async () => [existing({ id: 'a' }), existing({ id: 'b' })]),
    });
    const report = await runInstagramImport(request([RECIPE]), deps);
    expect(report.skipped).toBe(1);
    expect(deps.replace).not.toHaveBeenCalled();
    expect(deps.save).not.toHaveBeenCalled();
  });

  it('counts a failed replace as a failure and leaves the recipe', async () => {
    const { deps } = makeDeps({
      findExisting: vi.fn(async () => [existing()]),
      replace: vi.fn(async () => ({ ok: false as const, message: 'no' })),
    });
    const report = await runInstagramImport(request([RECIPE]), deps);
    expect(report.failed).toEqual([{ url: RECIPE, reason: 'replace-failed' }]);
  });

  it('looks up saved recipes one window of posts at a time', async () => {
    const links = Array.from({ length: 120 }, (_, i) => url(`POST${String(i).padStart(6, '0')}`));
    const { deps } = makeDeps();
    await runInstagramImport(request(links), deps);
    expect(deps.findExisting).toHaveBeenCalledTimes(1);
  });
});

describe('parseRunRequest replaceEdited', () => {
  it.each<[unknown, boolean | null]>([
    [undefined, false],
    [true, true],
    [false, false],
    ['yes', null],
  ])('reads %j as %j', (value, expected) => {
    const parsed = parseRunRequest({ links: [RECIPE], start: 0, replaceEdited: value });
    expect(parsed === null ? null : parsed.replaceEdited).toBe(expected);
  });
});

describe('calls that overlap', () => {
  it('saves each post once', async () => {
    const links = Array.from({ length: 20 }, (_, i) => url(`SAME${String(i).padStart(6, '0')}`));
    const stored: ExistingRecipe[] = [];
    const overlapping = () =>
      makeDeps({
        fetchPage: vi.fn(async (link: string): Promise<FetchResult> => ({
          ok: true,
          finalUrl: link,
          html: postPage('Soup\n\nIngredients:\n1 cup lentils\n2 carrots'),
        })),
        findExisting: vi.fn(async (urls: readonly string[]) =>
          stored.filter((recipe) => urls.includes(recipe.sourceUrl!)),
        ),
        save: vi.fn(async (input) => {
          const id = `r${stored.length}`;
          stored.push(existing({ id, sourceUrl: input.sourceUrl }));
          return { ok: true as const, value: id };
        }),
        replace: vi.fn(async (id: string) => ({
          ok: true as const,
          value: id,
          unchanged: true,
        })),
      }).deps;
    // The second call has looked up its window of posts, and then the first,
    // still going on the server, saves all of them.
    const second = overlapping();
    const lookUp = second.findExisting;
    let first: RunReport | null = null;
    second.findExisting = async (urls) => {
      const found = await lookUp(urls);
      first ??= await runInstagramImport(request(links), overlapping());
      return found;
    };
    const report = await runInstagramImport(request(links), second);
    expect(stored).toHaveLength(20);
    expect(first!.imported).toHaveLength(20);
    expect(report.imported).toEqual([]);
    expect(report.unchanged).toBe(20);
  });
});
