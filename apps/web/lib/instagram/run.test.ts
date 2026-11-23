import { buildCatalogIndex, pickCollection, readInstagramExport } from '@beryl/core';
import { describe, expect, it, vi } from 'vitest';
import { emptyValues } from '../recipes/validate';
import type { AttentionInput } from '../attention/validate';
import type { ImportOutcome } from '../recipes/import/import-recipe';
import type { FetchResult } from '@beryl/core';
import {
  INSTAGRAM_RUN_LIMITS,
  parseRunRequest,
  runInstagramImport,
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
};

function makeDeps(overrides: Partial<RunDeps> = {}) {
  const recorded: AttentionInput[] = [];
  let clock = 0;
  const deps: RunDeps = {
    findImported: vi.fn(async () => new Set<string>()),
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

const request = (links: string[], start = 0): RunRequest => {
  const parsed = parseRunRequest({ links, start });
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
      failed: [{ url: BROKEN, reason: 'http-404' }],
      alreadyImported: 0,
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

  it('records a failure once per link', async () => {
    const { deps } = makeDeps({ hasOpenFailure: async () => true });
    await runInstagramImport(request([BROKEN]), deps);
    expect(deps.recordFailure).not.toHaveBeenCalled();
  });

  it('keeps going when recording a failure throws', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { deps } = makeDeps({ hasOpenFailure: async () => Promise.reject(new Error('db')) });
    const report = await runInstagramImport(request([BROKEN, PHOTO]), deps);
    expect(report.noRecipe).toEqual([PHOTO]);
    error.mockRestore();
  });

  it('skips posts already imported, in either link form', async () => {
    const reel = 'https://www.instagram.com/reel/RECIPE0001/';
    const { deps } = makeDeps({ findImported: async () => new Set([reel]) });
    const report = await runInstagramImport(request([RECIPE, PHOTO]), deps);
    expect(report.alreadyImported).toBe(1);
    expect(deps.fetchPage).toHaveBeenCalledTimes(1);
    expect(deps.save).not.toHaveBeenCalled();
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
        clock += 100_000;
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

  it('skips a linked page that is already saved', async () => {
    const { deps } = withCaption(`Full recipe at ${PIE_URL}`);
    vi.mocked(deps.findImported)
      .mockResolvedValueOnce(new Set())
      .mockResolvedValueOnce(new Set([PIE_URL]));
    const report = await runInstagramImport(request([PHOTO]), deps);
    expect(report.alreadyImported).toBe(1);
    expect(deps.save).not.toHaveBeenCalled();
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
    });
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
