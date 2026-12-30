import { describe, expect, it } from 'vitest';
import type { FetchResult } from '../recipe-import/fetch-page';
import {
  RECIPES_LIMITS,
  createRecipesHandler,
  parseRecipesRequest,
  type RecipesFunction,
  type RpcResult,
} from './handler';

// Made-up values. Not real tokens, sites, or posts.
const BASE = 'https://project.example.test/functions/v1/recipes';
const TOKEN = `bgs_${'A'.repeat(43)}`;
const RECIPE_ID = '00000000-0000-4000-8000-000000000001';
const PAGE_URL = 'https://recipes.example/lentil-soup';
const POST_URL = 'https://www.instagram.com/p/AbCdE12345/';

const RECIPE_PAGE = `<!doctype html><html><head><script type="application/ld+json">${JSON.stringify(
  {
    '@context': 'https://schema.org',
    '@type': 'Recipe',
    name: 'Lentil soup',
    recipeYield: '4',
    recipeIngredient: ['200 g red lentils', '1 onion, chopped', '1 litre stock'],
    recipeInstructions: ['Soften the onion.', 'Add the lentils and stock.', 'Simmer.'],
  },
)}</script></head><body></body></html>`;

const PLAIN_PAGE = '<!doctype html><html><head><title>About</title></head><body>Hi</body></html>';
const LOGIN_PAGE = '<!doctype html><html><head><title>Log in</title></head><body></body></html>';

const CAPTION = [
  'Tomato pasta',
  'Ingredients',
  '200 g spaghetti',
  '2 tbsp olive oil',
  '400 g chopped tomatoes',
  'Method',
  'Cook the pasta.',
  'Warm the tomatoes in the oil and toss.',
].join('\n');

const instagramPage = (caption: string) =>
  `<!doctype html><html><head><meta property="og:description" content="12 likes, 1 comments - cook.example on May 1, 2026: &quot;${caption.replace(
    /\n/g,
    '&#10;',
  )}&quot;."></head><body></body></html>`;

const page = (html: string, finalUrl = PAGE_URL): FetchResult => ({ ok: true, html, finalUrl });

interface Call {
  fn: RecipesFunction;
  args: Record<string, unknown>;
}

type Answers = Partial<Record<RecipesFunction, RpcResult>>;

const DEFAULT_ANSWERS: Required<Answers> = {
  recipes_begin: { ok: true, data: { existing: null } },
  recipes_catalog: { ok: true, data: [{ id: RECIPE_ID, name: 'onion', aliases: ['onions'] }] },
  recipes_save_recipe: { ok: true, data: { id: RECIPE_ID, title: 'Lentil soup', already: false } },
  recipes_record_import: { ok: true, data: null },
  recipes_save_source: { ok: true, data: null },
  recipes_record_failure: { ok: true, data: { recorded: true } },
  recipes_replace_recipe: {
    ok: true,
    data: { id: RECIPE_ID, title: 'Lentil soup', result: 'replaced' },
  },
  recipes_ask_replace: { ok: true, data: { recorded: true } },
};

function setup(fetched: FetchResult | ((url: string) => FetchResult), answers: Answers = {}) {
  const calls: Call[] = [];
  const fetchedUrls: string[] = [];
  const logs: unknown[] = [];
  const handler = createRecipesHandler({
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      return answers[fn] ?? DEFAULT_ANSWERS[fn];
    },
    fetchPage: async (url) => {
      fetchedUrls.push(url);
      return typeof fetched === 'function' ? fetched(url) : fetched;
    },
    logError: (event, fields) => logs.push({ event, fields }),
  });
  return { handler, calls, fetchedUrls, logs };
}

function post(body: unknown, headers: Record<string, string> = {}, path = '/v1/recipes'): Request {
  return new Request(`${BASE}${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${TOKEN}`, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function read(response: Response): Promise<Record<string, unknown>> {
  return (await response.json()) as Record<string, unknown>;
}

const fnsOf = (calls: Call[]) => calls.map((call) => call.fn);
const argsOf = (calls: Call[], fn: RecipesFunction) => calls.find((call) => call.fn === fn)?.args;

describe('a recipe link', () => {
  it('saves the recipe and returns its title', async () => {
    const { handler, calls, fetchedUrls } = setup(page(RECIPE_PAGE));
    const response = await handler(post({ url: PAGE_URL }));
    expect(response.status).toBe(200);
    const body = await read(response);
    expect(body).toMatchObject({
      ok: true,
      result: 'saved',
      recipe_id: RECIPE_ID,
      summary: 'Beryl: saved "Lentil soup" to try.',
    });
    expect(fetchedUrls).toEqual([PAGE_URL]);
    expect(fnsOf(calls)).toEqual([
      'recipes_begin',
      'recipes_catalog',
      'recipes_save_recipe',
      'recipes_record_import',
      'recipes_save_source',
    ]);

    const save = argsOf(calls, 'recipes_save_recipe')!;
    expect(save.recipe).toMatchObject({
      title: 'Lentil soup',
      source_url: PAGE_URL,
      servings: 4,
      steps: ['Soften the onion.', 'Add the lentils and stock.', 'Simmer.'],
    });
    expect(save.partial).toBe(false);
    const rows = save.ingredients as { original_text: string; canonical_ingredient_id: string }[];
    expect(rows.map((row) => row.original_text)).toEqual([
      '200 g red lentils',
      '1 onion, chopped',
      '1 litre stock',
    ]);
    expect(rows[1]?.canonical_ingredient_id).toBe(RECIPE_ID);
  });

  it('logs the new recipe as an import, with the device and recipe', async () => {
    const { handler, calls } = setup(page(RECIPE_PAGE));
    await handler(post({ url: PAGE_URL }));
    const logged = argsOf(calls, 'recipes_record_import')!;
    expect(logged.device_token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(logged.recipe_id).toBe(RECIPE_ID);
  });

  it('keeps the reader view of the page as the source of a new recipe', async () => {
    const { handler, calls } = setup(page(RECIPE_PAGE));
    await handler(post({ url: PAGE_URL }));
    const kept = argsOf(calls, 'recipes_save_source')!;
    expect(kept.device_token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(kept.recipe_id).toBe(RECIPE_ID);
    expect(kept.source_url).toBe(PAGE_URL);
    expect(kept.content).toContain('# Lentil soup');
    expect(kept.content).toContain('- 200 g red lentils');
    expect(kept.content).not.toContain('<script');
  });

  it('keeps the caption of an Instagram post as the source', async () => {
    const { handler, calls } = setup(page(instagramPage(CAPTION), POST_URL));
    await handler(post({ url: POST_URL }));
    const kept = argsOf(calls, 'recipes_save_source')!;
    expect(kept.source_url).toBe(POST_URL);
    expect(kept.content).toContain('200 g spaghetti');
  });

  it('still answers "saved" when keeping the source fails', async () => {
    const { handler, logs } = setup(page(RECIPE_PAGE), {
      recipes_save_source: { ok: false, code: '22023' },
    });
    const response = await handler(post({ url: PAGE_URL }));
    expect(await read(response)).toMatchObject({ ok: true, result: 'saved' });
    expect(logs).toEqual([{ event: 'recipes save source failed', fields: { code: '22023' } }]);
  });

  it('does not keep a source for a recipe that was already saved', async () => {
    const { handler, calls } = setup(page(RECIPE_PAGE), {
      recipes_begin: {
        ok: true,
        data: { existing: { id: RECIPE_ID, title: 'Old soup', edited: true } },
      },
    });
    await handler(post({ url: PAGE_URL }));
    expect(fnsOf(calls)).not.toContain('recipes_save_source');
  });

  it('still answers "saved" when the import log call fails', async () => {
    const { handler, logs } = setup(page(RECIPE_PAGE), {
      recipes_record_import: { ok: false, code: '57014' },
    });
    const response = await handler(post({ url: PAGE_URL }));
    expect(response.status).toBe(200);
    expect(await read(response)).toMatchObject({ ok: true, result: 'saved' });
    expect(logs).toEqual([{ event: 'recipes record import failed', fields: { code: '57014' } }]);
  });

  it('still answers "saved" when the import log call throws', async () => {
    const logs: unknown[] = [];
    const handler = createRecipesHandler({
      rpc: async (fn) => {
        if (fn === 'recipes_record_import') throw new TypeError('network down with a secret');
        return DEFAULT_ANSWERS[fn];
      },
      fetchPage: async () => page(RECIPE_PAGE),
      logError: (event, fields) => logs.push({ event, fields }),
    });
    const response = await handler(post({ url: PAGE_URL }));
    expect(response.status).toBe(200);
    expect(await read(response)).toMatchObject({ ok: true, result: 'saved' });
    expect(logs).toEqual([
      { event: 'recipes record import threw', fields: { error: 'TypeError' } },
    ]);
  });

  it('does not log a recipe that was already saved', async () => {
    const { handler, calls } = setup(page(RECIPE_PAGE), {
      recipes_begin: {
        ok: true,
        data: { existing: { id: RECIPE_ID, title: 'Old soup', edited: true } },
      },
    });
    await handler(post({ url: PAGE_URL }));
    expect(fnsOf(calls)).not.toContain('recipes_record_import');
  });

  it('checks the token, role, and rate limit before fetching', async () => {
    const { handler, calls } = setup(page(RECIPE_PAGE));
    await handler(post({ url: PAGE_URL }));
    const begin = argsOf(calls, 'recipes_begin')!;
    expect(begin.device_token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(begin.source_urls).toEqual([PAGE_URL, `${PAGE_URL}/`]);
  });

  it('reports a recipe the save found by its page address', async () => {
    const { handler } = setup(page(RECIPE_PAGE), {
      recipes_save_recipe: { ok: true, data: { id: RECIPE_ID, title: 'Old soup', already: true } },
    });
    const body = await read(await handler(post({ url: PAGE_URL })));
    expect(body.result).toBe('already_saved');
  });

  it('finds the link inside a url value with words around it', async () => {
    const { handler, fetchedUrls } = setup(page(RECIPE_PAGE));
    const response = await handler(post({ url: `Look at this ${PAGE_URL} later` }));
    expect(response.status).toBe(200);
    expect(fetchedUrls).toEqual([PAGE_URL]);
  });

  it('takes the link from the text when there is no url', async () => {
    const { handler, fetchedUrls } = setup(page(RECIPE_PAGE));
    const response = await handler(post({ text: `Look at this ${PAGE_URL} later` }));
    expect(response.status).toBe(200);
    expect(fetchedUrls).toEqual([PAGE_URL]);
  });
});

const saved = (edited: boolean): Answers => ({
  recipes_begin: {
    ok: true,
    data: { existing: { id: RECIPE_ID, title: 'Lentil soup', edited } },
  },
});

describe('a link that is already saved', () => {
  it('replaces a recipe nobody edited, with the page read again', async () => {
    const { handler, calls, fetchedUrls } = setup(page(RECIPE_PAGE), saved(false));
    const response = await handler(post({ url: PAGE_URL }));
    expect(response.status).toBe(200);
    const body = await read(response);
    expect(body).toMatchObject({ ok: true, result: 'replaced', recipe_id: RECIPE_ID });
    expect(body.summary).toBe('Beryl: updated "Lentil soup" from the page.');
    expect(fetchedUrls).toEqual([PAGE_URL]);
    expect(fnsOf(calls)).toEqual(['recipes_begin', 'recipes_catalog', 'recipes_replace_recipe']);
    const args = argsOf(calls, 'recipes_replace_recipe')!;
    expect(args).toMatchObject({
      recipe_id: RECIPE_ID,
      source_urls: [PAGE_URL, `${PAGE_URL}/`],
      source_url: PAGE_URL,
    });
    expect(args.device_token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(args.recipe).toMatchObject({ title: 'Lentil soup', source_url: PAGE_URL });
    expect(args.ingredients).toHaveLength(3);
    expect(String(args.source_content)).toContain('red lentils');
  });

  it('does not save a new recipe or log a new import itself', async () => {
    const { handler, calls } = setup(page(RECIPE_PAGE), saved(false));
    await handler(post({ url: PAGE_URL }));
    expect(fnsOf(calls)).not.toContain('recipes_save_recipe');
    expect(fnsOf(calls)).not.toContain('recipes_record_import');
    expect(fnsOf(calls)).not.toContain('recipes_save_source');
  });

  it('asks about an edited recipe, with a fingerprint of the page it read', async () => {
    const { handler, calls, fetchedUrls } = setup(page(RECIPE_PAGE), saved(true));
    const body = await read(await handler(post({ url: `${PAGE_URL}#top` })));
    expect(body).toMatchObject({ ok: true, result: 'asked', recipe_id: RECIPE_ID });
    expect(body.summary).toBe(
      'Beryl: "Lentil soup" is already saved, and you have changed it. Replace or keep it in To fix.',
    );
    expect(fetchedUrls).toHaveLength(1);
    expect(fnsOf(calls)).toEqual(['recipes_begin', 'recipes_ask_replace']);
    expect(argsOf(calls, 'recipes_ask_replace')).toMatchObject({
      recipe_id: RECIPE_ID,
      source_urls: [PAGE_URL, `${PAGE_URL}/`],
    });
    expect(argsOf(calls, 'recipes_ask_replace')).not.toHaveProperty('url');
    expect(argsOf(calls, 'recipes_ask_replace')!.page_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('gives the same fingerprint for the same page, and another when the recipe changes', async () => {
    const hashOf = async (html: string) => {
      const { handler, calls } = setup(page(html), saved(true));
      await handler(post({ url: PAGE_URL }));
      return argsOf(calls, 'recipes_ask_replace')!.page_hash;
    };
    const first = await hashOf(RECIPE_PAGE);
    expect(await hashOf(RECIPE_PAGE)).toBe(first);
    expect(await hashOf(RECIPE_PAGE.replace('red lentils', 'green lentils'))).not.toBe(first);
  });

  it('answers "already saved" when Keep mine held and nothing was filed', async () => {
    const { handler } = setup(page(RECIPE_PAGE), {
      ...saved(true),
      recipes_ask_replace: { ok: true, data: { recorded: false, reason: 'kept' } },
    });
    const body = await read(await handler(post({ url: PAGE_URL })));
    expect(body).toMatchObject({ ok: true, result: 'already_saved', recipe_id: RECIPE_ID });
    expect(String(body.summary)).not.toContain('Replace or keep it');
  });

  it('still says "asked" when an item is open already', async () => {
    const { handler } = setup(page(RECIPE_PAGE), {
      ...saved(true),
      recipes_ask_replace: { ok: true, data: { recorded: false, reason: 'open' } },
    });
    expect(await read(await handler(post({ url: PAGE_URL })))).toMatchObject({ result: 'asked' });
  });

  it.each([
    ['cannot be read', { ok: false, failure: { kind: 'unreachable' } } as FetchResult],
    ['has no recipe', page('<html><body>hello</body></html>')],
  ])('asks with no fingerprint when the page %s', async (_name, fetched) => {
    const { handler, calls } = setup(fetched, saved(true));
    expect(await read(await handler(post({ url: PAGE_URL })))).toMatchObject({ result: 'asked' });
    expect(argsOf(calls, 'recipes_ask_replace')!.page_hash).toBeNull();
  });

  it('treats a recipe that turned out edited as asked', async () => {
    const { handler } = setup(page(RECIPE_PAGE), {
      ...saved(false),
      recipes_replace_recipe: {
        ok: true,
        data: { id: RECIPE_ID, title: 'Lentil soup', result: 'asked' },
      },
    });
    expect(await read(await handler(post({ url: PAGE_URL })))).toMatchObject({ result: 'asked' });
  });

  it('answers "already saved" when the page is unchanged', async () => {
    const { handler } = setup(page(RECIPE_PAGE), {
      ...saved(false),
      recipes_replace_recipe: {
        ok: true,
        data: { id: RECIPE_ID, title: 'Lentil soup', result: 'unchanged' },
      },
    });
    const body = await read(await handler(post({ url: PAGE_URL })));
    expect(body).toMatchObject({ result: 'already_saved', recipe_id: RECIPE_ID });
    expect(body.summary).toBe('Beryl: "Lentil soup" is already saved.');
  });

  it.each([
    ['a page with no recipe', page(PLAIN_PAGE)],
    ['a page that cannot be fetched', { ok: false, failure: { kind: 'timeout' } } as FetchResult],
  ])('keeps the recipe when it gets %s', async (_name, fetched) => {
    const { handler, calls } = setup(fetched, saved(false));
    const body = await read(await handler(post({ url: PAGE_URL })));
    expect(body).toMatchObject({ result: 'already_saved', recipe_id: RECIPE_ID });
    expect(fnsOf(calls)).not.toContain('recipes_replace_recipe');
  });

  it('keeps the recipe when the database refuses the new values as outside its limits', async () => {
    const { handler } = setup(page(RECIPE_PAGE), {
      ...saved(false),
      recipes_replace_recipe: { ok: false, code: '22023' },
    });
    expect(await read(await handler(post({ url: PAGE_URL })))).toMatchObject({
      result: 'already_saved',
    });
  });

  it.each([
    ['untouched', false],
    ['edited', true],
  ])(
    'never replaces or asks for an Instagram post (%s), even with shared text',
    async (_n, edited) => {
      const { handler, calls } = setup(page(LOGIN_PAGE, POST_URL), saved(edited));
      const body = await read(
        await handler(
          post({ url: POST_URL, text: `${CAPTION}\n${POST_URL}`, text_source: 'share' }),
        ),
      );
      expect(body).toMatchObject({ result: 'already_saved', recipe_id: RECIPE_ID });
      expect(fnsOf(calls)).toEqual(['recipes_begin']);
    },
  );

  it('maps database errors, and logs only the function and code', async () => {
    const { handler, logs } = setup(page(RECIPE_PAGE), {
      ...saved(false),
      recipes_replace_recipe: { ok: false, code: 'P0002' },
    });
    const response = await handler(post({ url: PAGE_URL }));
    expect(response.status).toBe(500);
    expect(logs).toEqual([
      { event: 'recipes rpc failed', fields: { fn: 'recipes_replace_recipe', code: 'P0002' } },
    ]);
  });

  it('refuses an unexpected answer from begin or replace', async () => {
    const odd = setup(page(RECIPE_PAGE), {
      recipes_begin: { ok: true, data: { existing: { id: RECIPE_ID, title: 'x' } } },
    });
    expect((await odd.handler(post({ url: PAGE_URL }))).status).toBe(500);
    const odd2 = setup(page(RECIPE_PAGE), {
      ...saved(false),
      recipes_replace_recipe: { ok: true, data: { result: 'surprise' } },
    });
    expect((await odd2.handler(post({ url: PAGE_URL }))).status).toBe(500);
  });
});

describe('an Instagram post', () => {
  it('saves the recipe from the caption', async () => {
    const { handler, calls } = setup(page(instagramPage(CAPTION), POST_URL));
    const body = await read(await handler(post({ url: `${POST_URL}?igsh=abc` })));
    expect(body.result).toBe('saved');
    const save = argsOf(calls, 'recipes_save_recipe')!;
    expect(save.recipe).toMatchObject({
      title: 'Tomato pasta',
      source_name: '@cook.example on Instagram',
      source_url: POST_URL,
    });
    expect(argsOf(calls, 'recipes_begin')?.source_urls).toEqual([
      'https://www.instagram.com/p/AbCdE12345/',
      'https://www.instagram.com/reel/AbCdE12345/',
    ]);
  });

  it('uses text with the post link when the caption is behind a sign-in wall', async () => {
    const { handler, calls } = setup(page(LOGIN_PAGE, 'https://www.instagram.com/accounts/login/'));
    const body = await read(
      await handler(post({ url: POST_URL, text: `${CAPTION}\n${POST_URL}?igsh=abc` })),
    );
    expect(body.result).toBe('saved');
    const save = argsOf(calls, 'recipes_save_recipe')!;
    expect(save.recipe).toMatchObject({
      title: 'Tomato pasta',
      source_name: 'Instagram',
      source_url: POST_URL,
    });
  });

  it('uses the shared text when the post cannot be fetched', async () => {
    const { handler } = setup({ ok: false, failure: { kind: 'timeout' } });
    const body = await read(
      await handler(post({ url: POST_URL, text: CAPTION, text_source: 'share' })),
    );
    expect(body.result).toBe('saved');
  });

  it.each([
    ['the post link in another form', `${CAPTION}\nhttps://instagram.com/reel/AbCdE12345/`],
    ['the post link with no scheme', `${CAPTION}\n(instagram.com/p/AbCdE12345)`],
    ['text marked as shared', CAPTION],
  ])('saves from text with %s', async (name, text) => {
    const { handler } = setup(page(LOGIN_PAGE, 'https://www.instagram.com/accounts/login/'));
    const text_source = name === 'text marked as shared' ? 'share' : 'clipboard';
    const body = await read(await handler(post({ url: POST_URL, text, text_source })));
    expect(body.result).toBe('saved');
  });

  it.each([
    ['no post link', CAPTION],
    ['another post link', `${CAPTION}\nhttps://www.instagram.com/p/ZzZzZ99999/`],
    ['a page link only', `${CAPTION}\n${PAGE_URL}`],
    ['text_source of clipboard', CAPTION],
  ])('an unreadable caption plus clipboard text with %s goes to To fix', async (_name, text) => {
    const { handler, calls } = setup(page(LOGIN_PAGE, 'https://www.instagram.com/accounts/login/'));
    const body = await read(await handler(post({ url: POST_URL, text, text_source: 'clipboard' })));
    expect(body.result).toBe('to_fix');
    expect(fnsOf(calls)).toEqual(['recipes_begin', 'recipes_record_failure']);
    expect(argsOf(calls, 'recipes_record_failure')).toMatchObject({
      url: POST_URL,
      reason: 'login-wall',
      shared_text: text,
    });
  });

  it('treats a missing text_source as the clipboard', async () => {
    const { handler } = setup(page(LOGIN_PAGE, 'https://www.instagram.com/accounts/login/'));
    const body = await read(await handler(post({ url: POST_URL, text: CAPTION })));
    expect(body.result).toBe('to_fix');
  });

  it('puts a sign-in wall with no text in To fix', async () => {
    const { handler, calls } = setup(page(LOGIN_PAGE, 'https://www.instagram.com/accounts/login/'));
    const body = await read(await handler(post({ url: POST_URL })));
    expect(body).toMatchObject({
      result: 'to_fix',
      summary: 'Beryl: no recipe found. The link is in To fix.',
    });
    expect(argsOf(calls, 'recipes_record_failure')).toMatchObject({
      url: POST_URL,
      reason: 'login-wall',
      shared_text: null,
    });
  });
});

describe('no recipe', () => {
  it.each([
    ['a page with no recipe', page(PLAIN_PAGE), 'no-recipe'],
    ['a blocked address', { ok: false, failure: { kind: 'blocked' } } as FetchResult, 'blocked'],
    [
      'a site error',
      { ok: false, failure: { kind: 'http-error', status: 404 } } as FetchResult,
      'http-404',
    ],
  ])('%s makes a To fix item with the link and text', async (_name, fetched, reason) => {
    const { handler, calls } = setup(fetched);
    const body = await read(await handler(post({ url: PAGE_URL, text: 'Gran said try this' })));
    expect(body.result).toBe('to_fix');
    expect(fnsOf(calls)).toEqual(['recipes_begin', 'recipes_record_failure']);
    expect(argsOf(calls, 'recipes_record_failure')).toMatchObject({
      url: PAGE_URL,
      reason,
      summary: 'A shared link had no recipe we could read.',
      shared_text: 'Gran said try this',
    });
  });

  it.each([
    ['clipboard', 'clipboard'],
    ['share', 'share'],
    ['the page link', 'clipboard'],
  ])('never saves a page without a recipe from text (%s)', async (name, source) => {
    const text = name === 'the page link' ? `${CAPTION}\n${PAGE_URL}` : CAPTION;
    const { handler, calls } = setup(page(PLAIN_PAGE));
    const body = await read(await handler(post({ url: PAGE_URL, text, text_source: source })));
    expect(body.result).toBe('to_fix');
    expect(fnsOf(calls)).toEqual(['recipes_begin', 'recipes_record_failure']);
    expect(argsOf(calls, 'recipes_record_failure')).toMatchObject({
      url: PAGE_URL,
      reason: 'no-recipe',
      shared_text: text,
    });
  });

  it('never saves a page that cannot be fetched from text', async () => {
    const { handler, calls } = setup({ ok: false, failure: { kind: 'timeout' } });
    const body = await read(await handler(post({ url: PAGE_URL, text: CAPTION })));
    expect(body.result).toBe('to_fix');
    expect(fnsOf(calls)).toEqual(['recipes_begin', 'recipes_record_failure']);
  });

  it('keeps the link when the database refuses a recipe as outside its limits', async () => {
    const { handler, calls } = setup(page(RECIPE_PAGE), {
      recipes_save_recipe: { ok: false, code: '22023' },
    });
    const body = await read(await handler(post({ url: PAGE_URL })));
    expect(body.result).toBe('to_fix');
    expect(argsOf(calls, 'recipes_record_failure')).toMatchObject({
      url: PAGE_URL,
      reason: 'invalid-recipe',
    });
  });

  it('keeps at most the stored-text limit', async () => {
    const { handler, calls } = setup(page(PLAIN_PAGE));
    await handler(post({ url: PAGE_URL, text: 'x'.repeat(RECIPES_LIMITS.text + 50) }));
    const text = argsOf(calls, 'recipes_record_failure')?.shared_text as string;
    expect(text.length).toBe(RECIPES_LIMITS.storedText);
  });

  it('drops credentials and the fragment from the stored link', async () => {
    const { handler, calls } = setup(page(PLAIN_PAGE));
    await handler(post({ url: 'https://recipes.example/soup#step-2' }));
    expect(argsOf(calls, 'recipes_record_failure')?.url).toBe('https://recipes.example/soup');
  });
});

describe('refusals', () => {
  it.each([
    ['28000', 401, 'unauthorized'],
    ['BR403', 403, 'forbidden'],
    ['53400', 429, 'rate_limited'],
    ['42501', 500, 'server_error'],
    ['XX000', 500, 'server_error'],
  ])('a begin error %s gives %i and fetches nothing', async (code, status, error) => {
    const { handler, fetchedUrls } = setup(page(RECIPE_PAGE), {
      recipes_begin: { ok: false, code },
    });
    const response = await handler(post({ url: PAGE_URL }));
    expect(response.status).toBe(status);
    expect((await read(response)).error).toBe(error);
    expect(fetchedUrls).toEqual([]);
  });

  it('sends retry-after with a rate limit', async () => {
    const { handler } = setup(page(RECIPE_PAGE), {
      recipes_begin: { ok: false, code: '53400' },
    });
    const response = await handler(post({ url: PAGE_URL }));
    expect(response.headers.get('retry-after')).toBe('3600');
  });

  it.each([
    ['no header', {}],
    ['another scheme', { authorization: `Basic ${TOKEN}` }],
    ['a bad token shape', { authorization: 'Bearer nope' }],
  ])('%s gives 401 before any call', async (_name, headers) => {
    const { handler, calls } = setup(page(RECIPE_PAGE));
    const request = new Request(`${BASE}/v1/recipes`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ url: PAGE_URL }),
    });
    const response = await handler(request);
    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toBe('Bearer');
    expect(calls).toEqual([]);
  });

  it.each([
    ['not JSON', '{nope'],
    ['an array', '[]'],
    ['no link', { text: 'just words' }],
    ['a url that is not text', { url: 42 }],
    ['a local address', { url: 'https://localhost/x' }],
    ['an IP address', { url: 'https://10.0.0.1/x' }],
    ['another scheme', { url: 'file:///etc/passwd' }],
  ])('%s gives 400 before any call', async (_name, body) => {
    const { handler, calls } = setup(page(RECIPE_PAGE));
    const response = await handler(post(body));
    expect(response.status).toBe(400);
    expect(calls).toEqual([]);
  });

  it('refuses a body over the limit', async () => {
    const { handler, calls } = setup(page(RECIPE_PAGE));
    const response = await handler(
      post({ url: PAGE_URL, text: 'x'.repeat(RECIPES_LIMITS.bodyBytes) }),
    );
    expect(response.status).toBe(413);
    expect(calls).toEqual([]);
  });

  it('refuses a declared length over the limit without reading', async () => {
    const { handler } = setup(page(RECIPE_PAGE));
    const response = await handler(
      post({ url: PAGE_URL }, { 'content-length': String(RECIPES_LIMITS.bodyBytes + 1) }),
    );
    expect(response.status).toBe(413);
  });

  it.each([
    ['GET', '/v1/recipes', 405],
    ['POST', '/v1/other', 404],
  ])('%s %s gives %i', async (method, path, status) => {
    const { handler } = setup(page(RECIPE_PAGE));
    const response = await handler(
      new Request(`${BASE}${path}`, { method, headers: { authorization: `Bearer ${TOKEN}` } }),
    );
    expect(response.status).toBe(status);
  });

  it('logs only the function and code when a save fails', async () => {
    const { handler, logs } = setup(page(RECIPE_PAGE), {
      recipes_save_recipe: { ok: false, code: '23514' },
    });
    const response = await handler(post({ url: PAGE_URL, text: 'secret words' }));
    expect(response.status).toBe(500);
    expect(JSON.stringify(logs)).not.toContain('recipes.example');
    expect(JSON.stringify(logs)).not.toContain('secret');
    const body = await read(response);
    expect(body.summary).toBe('Beryl: sharing failed. Try again later.');
  });

  it('refuses an unexpected catalog shape', async () => {
    const { handler } = setup(page(RECIPE_PAGE), {
      recipes_catalog: { ok: true, data: { not: 'a list' } },
    });
    expect((await handler(post({ url: PAGE_URL }))).status).toBe(500);
  });
});

describe('parseRecipesRequest', () => {
  it.each([
    [{ url: PAGE_URL }, { url: PAGE_URL, text: '', textSource: 'clipboard' }],
    [
      { url: ` ${PAGE_URL} `, text: '  hi  ' },
      { url: PAGE_URL, text: 'hi', textSource: 'clipboard' },
    ],
    [
      { url: PAGE_URL, text: 'hi', text_source: 'share' },
      { url: PAGE_URL, text: 'hi', textSource: 'share' },
    ],
    [
      { url: PAGE_URL, text: 'hi', text_source: 'other' },
      { url: PAGE_URL, text: 'hi', textSource: 'clipboard' },
    ],
    [
      { url: 'http://recipes.example/a' },
      { url: 'https://recipes.example/a', text: '', textSource: 'clipboard' },
    ],
    [
      { url: '', text: `see ${PAGE_URL}` },
      { url: PAGE_URL, text: `see ${PAGE_URL}`, textSource: 'clipboard' },
    ],
    [{ url: `Look at this ${PAGE_URL}` }, { url: PAGE_URL, text: '', textSource: 'clipboard' }],
    [{ url: 'Look at this, no link' }, null],
    [{ url: 'Look at this https://localhost/x' }, null],
    [{ url: null, text: null }, null],
    [{ url: 'https://user:pw@recipes.example/' }, null],
    [{ url: 'https://recipes.example:8443/' }, null],
    [{ url: `https://recipes.example/${'a'.repeat(2000)}` }, null],
    [{ text: 7 }, null],
    ['a string', null],
  ])('%j reads as %j', (body, expected) => {
    expect(parseRecipesRequest(body)).toEqual(expected);
  });
});

describe('an Instagram post that gives no recipe', () => {
  // The shape of the reported post: a hook, then "comment for the recipe".
  const BY_MESSAGE = [
    'The crispiest sheet pan gnocchi you will make this week',
    'Comment GNOCCHI and I will send you the full recipe!',
    '#dinner #easyrecipes',
  ].join('\n');
  const NOTHING = 'A sunny day at the market.';
  const HINT = 'The full recipe is on the slides.';
  const SHARED = `${POST_URL}?img_index=3&igsh=abc#top`;

  const failureOf = async (caption: string, body: Record<string, unknown>) => {
    const setupResult = setup(page(instagramPage(caption), POST_URL));
    await setupResult.handler(post(body));
    return { ...setupResult, args: argsOf(setupResult.calls, 'recipes_record_failure') };
  };

  it.each([
    ['an offer by message', BY_MESSAGE, POST_URL, 'recipe-by-message'],
    ['an offer by message, several pictures', BY_MESSAGE, SHARED, 'recipe-by-message'],
    ['no recipe', NOTHING, POST_URL, 'no-recipe'],
    ['no recipe, several pictures', NOTHING, SHARED, 'recipe-in-images'],
    ['a recipe that cannot be read', HINT, POST_URL, 'recipe-not-parsed'],
    ['a recipe that cannot be read, several pictures', HINT, SHARED, 'recipe-in-images'],
  ])('%s gives its reason, caption, and one address', async (_name, caption, url, reason) => {
    const { args, fetchedUrls } = await failureOf(caption, { url });
    expect(fetchedUrls).toEqual([POST_URL]);
    expect(args).toMatchObject({ url: POST_URL, reason, caption });
  });

  it('says why in the To fix summary', async () => {
    const { args } = await failureOf(NOTHING, { url: SHARED });
    expect(args?.summary).toBe('The recipe may be in the pictures. Open the post to copy it in.');
  });

  it.each([
    ['copied text that mentions a recipe', BY_MESSAGE, HINT, 'recipe-by-message'],
    ['copied text that offers it by message', NOTHING, BY_MESSAGE, 'recipe-by-message'],
    ['copied text with the link only', HINT, '', 'recipe-in-images'],
  ])('keeps the better reason with %s', async (_name, caption, text, reason) => {
    const { args } = await failureOf(caption, { url: SHARED, text: `${text}\n${POST_URL}` });
    expect(args?.reason).toBe(reason);
  });

  it('is read as a post when the link has a very long query', async () => {
    const { args, fetchedUrls } = await failureOf(NOTHING, {
      url: `${POST_URL}?utm=${'x'.repeat(600)}`,
    });
    expect(fetchedUrls).toEqual([POST_URL]);
    expect(args?.url).toBe(POST_URL);
  });

  it('cleans and cuts the caption', async () => {
    const { args } = await failureOf(`A\u202e day ${'x'.repeat(6000)}`, { url: POST_URL });
    const caption = args?.caption as string;
    expect(caption.startsWith('A day x')).toBe(true);
    expect(caption.length).toBeLessThanOrEqual(5000);
  });

  it('keeps the reason for a sign-in wall, with no caption, on a post with pictures', async () => {
    const { handler, calls } = setup(page(LOGIN_PAGE, 'https://www.instagram.com/accounts/login/'));
    await handler(post({ url: SHARED }));
    expect(argsOf(calls, 'recipes_record_failure')).toMatchObject({
      url: POST_URL,
      reason: 'login-wall',
    });
    expect(argsOf(calls, 'recipes_record_failure')).not.toHaveProperty('caption');
  });

  it.each([
    ['the database takes no caption yet', 'PGRST202', 200, 2],
    ['another database error', '42501', 500, 1],
  ])('when %s', async (_name, code, status, attempts) => {
    const { calls } = setup(page(LOGIN_PAGE));
    const handler = createRecipesHandler({
      rpc: async (fn, args) => {
        calls.push({ fn, args });
        if (fn === 'recipes_record_failure' && 'caption' in args) return { ok: false, code };
        return DEFAULT_ANSWERS[fn];
      },
      fetchPage: async () => page(instagramPage(NOTHING), POST_URL),
      logError: () => {},
    });
    const response = await handler(post({ url: POST_URL }));
    expect(response.status).toBe(status);
    expect(fnsOf(calls).filter((fn) => fn === 'recipes_record_failure')).toHaveLength(attempts);
  });
});

describe('an Instagram share link', () => {
  const SHARE = 'https://www.instagram.com/share/p/ZyXwV98765';

  it('is followed to its post by the page fetch', async () => {
    const { handler, calls, fetchedUrls } = setup(page(instagramPage(CAPTION), POST_URL));
    await handler(post({ url: SHARE }));
    expect(fetchedUrls).toEqual([SHARE, POST_URL]);
    expect(argsOf(calls, 'recipes_save_recipe')).toMatchObject({
      recipe: { source_url: POST_URL },
    });
  });

  const LOGIN = 'https://www.instagram.com/accounts/login/';

  it('reads the post a sign-in page names in next', async () => {
    const next = `${LOGIN}?next=%2Fp%2FAbCdE12345%2F`;
    const { handler, calls, fetchedUrls } = setup((url) =>
      url === SHARE ? page(LOGIN_PAGE, next) : page(LOGIN_PAGE, LOGIN),
    );
    await handler(post({ url: SHARE }));
    expect(fetchedUrls).toEqual([SHARE, POST_URL]);
    expect(argsOf(calls, 'recipes_record_failure')).toMatchObject({
      url: POST_URL,
      reason: 'login-wall',
    });
  });

  it('gives a sign-in wall when the sign-in page names no post', async () => {
    const { handler, calls } = setup(page(LOGIN_PAGE, LOGIN));
    await handler(post({ url: SHARE }));
    expect(argsOf(calls, 'recipes_record_failure')).toMatchObject({
      url: SHARE,
      reason: 'login-wall',
      summary: 'Instagram asked for a sign-in, so the caption could not be read.',
    });
  });

  it('answers already saved when the database keeps the saved post', async () => {
    const { handler } = setup(page(instagramPage(CAPTION), POST_URL), {
      recipes_save_recipe: { ok: true, data: { id: RECIPE_ID, title: 'Soup', already: true } },
    });
    expect((await read(await handler(post({ url: SHARE })))).result).toBe('already_saved');
  });

  it('stays as it is when it leads to no post', async () => {
    const { handler, calls } = setup(page(PLAIN_PAGE, SHARE));
    await handler(post({ url: SHARE }));
    expect(argsOf(calls, 'recipes_record_failure')).toMatchObject({
      url: SHARE,
      reason: 'no-recipe',
    });
  });
});
