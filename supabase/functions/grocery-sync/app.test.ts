// Tests for the grocery-sync function's wiring: key selection, the
// PostgREST call, and error mapping. Request handling itself is tested by
// Vitest in packages/core. These run under Deno with a fake fetch.

import { assertEquals, assertThrows } from 'jsr:@std/assert@1';
import { createApp } from './app.ts';

const URL_BASE = 'https://project.example.test';
// A well-formed device token: "bgs_" plus 43 base64url characters.
const TOKEN = `bgs_${'A'.repeat(43)}`;

const env = (values: Record<string, string>) => ({ get: (name: string) => values[name] });
const newStyle = env({
  SUPABASE_URL: URL_BASE,
  SUPABASE_SECRET_KEYS: JSON.stringify({ default: 'sb_secret_test' }),
});
const legacy = env({ SUPABASE_URL: URL_BASE, SUPABASE_SERVICE_ROLE_KEY: 'legacy.jwt.test' });

interface Seen {
  url: string;
  headers: Headers;
}

/** A fake fetch that records its call and answers with `status` and `body`. */
function fakeFetch(status: number, body: unknown, seen: Seen[] = []): typeof fetch {
  return (input, init) => {
    seen.push({ url: String(input), headers: new Headers(init?.headers) });
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  };
}

const pullRequest = (token: string = TOKEN) =>
  new Request(`${URL_BASE}/functions/v1/grocery-sync/v1/pull`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
  });

const EMPTY_PULL = { items: [], more: false };

Deno.test('a new-style key sends only the apikey header', async () => {
  const seen: Seen[] = [];
  const response = await createApp(newStyle, fakeFetch(200, EMPTY_PULL, seen))(pullRequest());
  assertEquals(response.status, 200);
  await response.body?.cancel();
  assertEquals(seen.length, 1);
  assertEquals(seen[0]?.url, `${URL_BASE}/rest/v1/rpc/grocery_sync_pull`);
  assertEquals(seen[0]?.headers.get('apikey'), 'sb_secret_test');
  assertEquals(seen[0]?.headers.has('authorization'), false);
});

Deno.test('a legacy key sends the apikey and authorization headers', async () => {
  const seen: Seen[] = [];
  const response = await createApp(legacy, fakeFetch(200, EMPTY_PULL, seen))(pullRequest());
  await response.body?.cancel();
  assertEquals(seen[0]?.headers.get('apikey'), 'legacy.jwt.test');
  assertEquals(seen[0]?.headers.get('authorization'), 'Bearer legacy.jwt.test');
});

Deno.test('a missing key throws at start', () => {
  assertThrows(
    () => createApp(env({ SUPABASE_URL: URL_BASE }), fakeFetch(200, null)),
    Error,
    'no Supabase secret key',
  );
});

Deno.test('a missing URL throws at start', () => {
  assertThrows(
    () => createApp(env({ SUPABASE_SERVICE_ROLE_KEY: 'k' }), fakeFetch(200, null)),
    Error,
    'SUPABASE_URL',
  );
});

Deno.test('a request with no token gets 401 before any call', async () => {
  const seen: Seen[] = [];
  const request = new Request(`${URL_BASE}/functions/v1/grocery-sync/v1/pull`, { method: 'POST' });
  const response = await createApp(newStyle, fakeFetch(200, EMPTY_PULL, seen))(request);
  assertEquals(response.status, 401);
  assertEquals(seen.length, 0);
  await response.body?.cancel();
});

Deno.test('a PostgREST error with code 28000 gives 401', async () => {
  const response = await createApp(newStyle, fakeFetch(400, { code: '28000' }))(pullRequest());
  assertEquals(response.status, 401);
  await response.body?.cancel();
});

Deno.test('a network error gives 500', async () => {
  const failing: typeof fetch = () => Promise.reject(new TypeError('network down'));
  const log = console.error;
  console.error = () => {};
  try {
    const response = await createApp(newStyle, failing)(pullRequest());
    assertEquals(response.status, 500);
    await response.body?.cancel();
  } finally {
    console.error = log;
  }
});

Deno.test('the pull happy path returns ids and titles', async () => {
  const items = [
    { id: '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b', title: 'Rice' },
    { id: '7a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d', title: 'Lentils' },
  ];
  const response = await createApp(newStyle, fakeFetch(200, { items, more: false }))(pullRequest());
  assertEquals(response.status, 200);
  const body = await response.json();
  assertEquals(
    body.ids,
    items.map((item) => item.id),
  );
  assertEquals(body.titles, ['Rice', 'Lentils']);
});
