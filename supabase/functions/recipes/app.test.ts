// Tests for the recipes function's wiring: key selection, the PostgREST
// calls, the guarded page fetch, and error mapping. Request handling itself
// is tested by Vitest in packages/core. These run under Deno with a fake
// fetch and a fake name lookup. Every site and token here is made up.

import { assertEquals, assertThrows } from 'jsr:@std/assert@1';
import { createApp, type Resolve } from './app.ts';

const URL_BASE = 'https://project.example.test';
const TOKEN = `bgs_${'A'.repeat(43)}`;
const PAGE_URL = 'https://recipes.example/soup';
const RECIPE_ID = '00000000-0000-4000-8000-000000000001';

const RECIPE_PAGE = `<html><head><script type="application/ld+json">${JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'Recipe',
  name: 'Lentil soup',
  recipeIngredient: ['200 g red lentils', '1 onion'],
  recipeInstructions: ['Simmer.'],
})}</script></head></html>`;

const env = (values: Record<string, string>) => ({ get: (name: string) => values[name] });
const newStyle = env({
  SUPABASE_URL: URL_BASE,
  SUPABASE_SECRET_KEYS: JSON.stringify({ default: 'sb_secret_test' }),
});
const legacy = env({ SUPABASE_URL: URL_BASE, SUPABASE_SERVICE_ROLE_KEY: 'legacy.jwt.test' });

const publicResolve: Resolve = () => Promise.resolve(['93.184.215.14']);
const privateResolve: Resolve = () => Promise.resolve(['10.0.0.5']);

interface Seen {
  url: string;
  headers: Headers;
  body: unknown;
}

type RpcAnswer = { status: number; body: unknown };

const RPC_OK: Record<string, RpcAnswer> = {
  recipes_begin: { status: 200, body: { existing: null } },
  recipes_catalog: { status: 200, body: [] },
  recipes_save_recipe: {
    status: 200,
    body: { id: RECIPE_ID, title: 'Lentil soup', already: false },
  },
  recipes_record_import: { status: 200, body: null },
  recipes_save_source: { status: 200, body: null },
  recipes_record_failure: { status: 200, body: { recorded: true } },
  recipes_replace_recipe: {
    status: 200,
    body: { id: RECIPE_ID, title: 'Lentil soup', result: 'replaced' },
  },
  recipes_ask_replace: { status: 200, body: { recorded: true } },
};

/** A fake fetch: PostgREST calls get `rpc` answers, any other address gets the page. */
function fakeFetch(
  seen: Seen[],
  rpc: Record<string, RpcAnswer> = RPC_OK,
  pageHtml = RECIPE_PAGE,
): typeof fetch {
  return (input, init) => {
    const url = String(input);
    seen.push({
      url,
      headers: new Headers(init?.headers),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : null,
    });
    const prefix = `${URL_BASE}/rest/v1/rpc/`;
    if (url.startsWith(prefix)) {
      const answer = rpc[url.slice(prefix.length)] ?? { status: 404, body: null };
      return Promise.resolve(new Response(JSON.stringify(answer.body), { status: answer.status }));
    }
    return Promise.resolve(
      new Response(pageHtml, { status: 200, headers: { 'content-type': 'text/html' } }),
    );
  };
}

const share = (body: unknown = { url: PAGE_URL }, token: string = TOKEN) =>
  new Request(`${URL_BASE}/functions/v1/recipes/v1/recipes`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const rpcCalls = (seen: Seen[]) =>
  seen.filter((call) => call.url.startsWith(`${URL_BASE}/rest/v1/rpc/`));
const pageCalls = (seen: Seen[]) =>
  seen.filter((call) => !call.url.startsWith(`${URL_BASE}/rest/v1/rpc/`));

Deno.test('a shared recipe link is saved and its title returned', async () => {
  const seen: Seen[] = [];
  const response = await createApp(newStyle, fakeFetch(seen), publicResolve)(share());
  assertEquals(response.status, 200);
  const body = await response.json();
  assertEquals(body.result, 'saved');
  assertEquals(body.summary, 'Beryl: saved "Lentil soup" to try.');
  assertEquals(
    rpcCalls(seen).map((call) => call.url.slice(`${URL_BASE}/rest/v1/rpc/`.length)),
    [
      'recipes_begin',
      'recipes_catalog',
      'recipes_save_recipe',
      'recipes_record_import',
      'recipes_save_source',
    ],
  );
  assertEquals(
    pageCalls(seen).map((call) => call.url),
    [PAGE_URL],
  );
});

const rpcNames = (seen: Seen[]) =>
  rpcCalls(seen).map((call) => call.url.slice(`${URL_BASE}/rest/v1/rpc/`.length));

Deno.test('a saved link that nobody edited is replaced from the page', async () => {
  const seen: Seen[] = [];
  const rpc = {
    ...RPC_OK,
    recipes_begin: {
      status: 200,
      body: { existing: { id: RECIPE_ID, title: 'Lentil soup', edited: false } },
    },
  };
  const response = await createApp(newStyle, fakeFetch(seen, rpc), publicResolve)(share());
  assertEquals(response.status, 200);
  assertEquals((await response.json()).result, 'replaced');
  assertEquals(rpcNames(seen), ['recipes_begin', 'recipes_catalog', 'recipes_replace_recipe']);
  assertEquals(
    pageCalls(seen).map((call) => call.url),
    [PAGE_URL],
  );
});

Deno.test('a saved link that was edited is asked about, with the page fingerprint', async () => {
  const seen: Seen[] = [];
  const rpc = {
    ...RPC_OK,
    recipes_begin: {
      status: 200,
      body: { existing: { id: RECIPE_ID, title: 'Lentil soup', edited: true } },
    },
  };
  const response = await createApp(newStyle, fakeFetch(seen, rpc), publicResolve)(share());
  assertEquals((await response.json()).result, 'asked');
  assertEquals(rpcNames(seen), ['recipes_begin', 'recipes_ask_replace']);
  // The page is read once, only to fingerprint it for Keep mine. It is not saved.
  assertEquals(
    pageCalls(seen).map((call) => call.url),
    [PAGE_URL],
  );
  const asked = rpcCalls(seen).find((call) => call.url.endsWith('/recipes_ask_replace'));
  const hash = (asked?.body as { page_hash?: unknown } | null)?.page_hash;
  assertEquals(typeof hash === 'string' && /^[0-9a-f]{64}$/.test(hash), true);
});

Deno.test('a new-style key goes on the apikey header only, and never to a page', async () => {
  const seen: Seen[] = [];
  const response = await createApp(newStyle, fakeFetch(seen), publicResolve)(share());
  await response.body?.cancel();
  assertEquals(pageCalls(seen).length > 0, true);
  for (const call of rpcCalls(seen)) {
    assertEquals(call.headers.get('apikey'), 'sb_secret_test');
    assertEquals(call.headers.has('authorization'), false);
  }
  for (const call of pageCalls(seen)) {
    assertEquals(call.headers.has('apikey'), false);
    assertEquals(call.headers.has('authorization'), false);
  }
});

Deno.test('a legacy key sends the apikey and authorization headers', async () => {
  const seen: Seen[] = [];
  const response = await createApp(legacy, fakeFetch(seen), publicResolve)(share());
  await response.body?.cancel();
  const first = rpcCalls(seen)[0];
  assertEquals(first?.headers.get('apikey'), 'legacy.jwt.test');
  assertEquals(first?.headers.get('authorization'), 'Bearer legacy.jwt.test');
});

Deno.test('the device token is sent only as its hash', async () => {
  const seen: Seen[] = [];
  const response = await createApp(newStyle, fakeFetch(seen), publicResolve)(share());
  await response.body?.cancel();
  for (const call of seen) {
    assertEquals(JSON.stringify(call.body ?? '').includes(TOKEN), false);
    assertEquals(
      [...call.headers.values()].some((value) => value.includes(TOKEN)),
      false,
    );
  }
  const begin = rpcCalls(seen)[0]?.body as { device_token_hash: string };
  assertEquals(/^[0-9a-f]{64}$/.test(begin.device_token_hash), true);
});

Deno.test('a name that resolves to a private address is not fetched', async () => {
  const seen: Seen[] = [];
  const response = await createApp(newStyle, fakeFetch(seen), privateResolve)(share());
  const body = await response.json();
  assertEquals(body.result, 'to_fix');
  assertEquals(pageCalls(seen).length, 0);
  const failure = rpcCalls(seen).at(-1)?.body as { reason: string };
  assertEquals(failure.reason, 'blocked');
});

Deno.test('an unknown device gets 401 and nothing is fetched', async () => {
  const seen: Seen[] = [];
  const rpc = { ...RPC_OK, recipes_begin: { status: 401, body: { code: '28000' } } };
  const response = await createApp(newStyle, fakeFetch(seen, rpc), publicResolve)(share());
  assertEquals(response.status, 401);
  await response.body?.cancel();
  assertEquals(pageCalls(seen).length, 0);
});

Deno.test('a sync device gets 403 and nothing is fetched', async () => {
  const seen: Seen[] = [];
  const rpc = { ...RPC_OK, recipes_begin: { status: 403, body: { code: 'BR403' } } };
  const response = await createApp(newStyle, fakeFetch(seen, rpc), publicResolve)(share());
  assertEquals(response.status, 403);
  await response.body?.cancel();
  assertEquals(pageCalls(seen).length, 0);
});

Deno.test('a device over its rate limit gets 429', async () => {
  const seen: Seen[] = [];
  const rpc = { ...RPC_OK, recipes_begin: { status: 400, body: { code: '53400' } } };
  const response = await createApp(newStyle, fakeFetch(seen, rpc), publicResolve)(share());
  assertEquals(response.status, 429);
  await response.body?.cancel();
});

Deno.test('a request with no token gets 401 before any call', async () => {
  const seen: Seen[] = [];
  const request = new Request(`${URL_BASE}/functions/v1/recipes/v1/recipes`, {
    method: 'POST',
    body: JSON.stringify({ url: PAGE_URL }),
  });
  const response = await createApp(newStyle, fakeFetch(seen), publicResolve)(request);
  assertEquals(response.status, 401);
  await response.body?.cancel();
  assertEquals(seen.length, 0);
});

Deno.test('a network error on the database gives a plain 500', async () => {
  const failing: typeof fetch = () => Promise.reject(new TypeError('network down'));
  const response = await createApp(newStyle, failing, publicResolve)(share());
  assertEquals(response.status, 500);
  const body = await response.json();
  assertEquals(body.summary, 'Beryl: sharing failed. Try again later.');
});

Deno.test('a missing key throws at start', () => {
  assertThrows(
    () => createApp(env({ SUPABASE_URL: URL_BASE }), fakeFetch([]), publicResolve),
    Error,
    'no Supabase secret key',
  );
});

Deno.test('a missing URL throws at start', () => {
  assertThrows(
    () => createApp(env({ SUPABASE_SERVICE_ROLE_KEY: 'k' }), fakeFetch([]), publicResolve),
    Error,
    'SUPABASE_URL',
  );
});

const PLAIN_PAGE = '<html><head><title>About</title></head><body>Hi</body></html>';
const CLIPBOARD_RECIPE = [
  'Tomato pasta',
  'Ingredients',
  '200 g spaghetti',
  '2 tbsp olive oil',
  'Method',
  'Cook the pasta.',
].join('\n');

Deno.test('clipboard text never saves a page that has no recipe', async () => {
  const seen: Seen[] = [];
  const app = createApp(newStyle, fakeFetch(seen, RPC_OK, PLAIN_PAGE), publicResolve);
  const body = await (await app(share({ url: PAGE_URL, text: CLIPBOARD_RECIPE }))).json();
  assertEquals(body.result, 'to_fix');
  const names = rpcCalls(seen).map((call) => call.url.slice(`${URL_BASE}/rest/v1/rpc/`.length));
  assertEquals(names, ['recipes_begin', 'recipes_record_failure']);
  const failure = rpcCalls(seen).at(-1)?.body as { shared_text: string };
  assertEquals(failure.shared_text, CLIPBOARD_RECIPE);
});

Deno.test('Instagram clipboard text without the post link goes to To fix', async () => {
  const post = 'https://www.instagram.com/p/AbCdE12345/';
  const seen: Seen[] = [];
  const app = createApp(newStyle, fakeFetch(seen, RPC_OK, PLAIN_PAGE), publicResolve);
  const body = await (await app(share({ url: post, text: CLIPBOARD_RECIPE }))).json();
  assertEquals(body.result, 'to_fix');

  const again: Seen[] = [];
  const withLink = createApp(newStyle, fakeFetch(again, RPC_OK, PLAIN_PAGE), publicResolve);
  const saved = await (
    await withLink(share({ url: post, text: `${CLIPBOARD_RECIPE}\n${post}` }))
  ).json();
  assertEquals(saved.result, 'saved');
});

Deno.test('the database calls do not follow redirects', async () => {
  const seen: Seen[] = [];
  let redirect: RequestRedirect | undefined;
  const inner = fakeFetch(seen);
  const spy: typeof fetch = (input, init) => {
    if (String(input).startsWith(`${URL_BASE}/rest/v1/rpc/`)) redirect = init?.redirect;
    return inner(input, init);
  };
  const response = await createApp(newStyle, spy, publicResolve)(share());
  await response.body?.cancel();
  assertEquals(redirect, 'error');
});
