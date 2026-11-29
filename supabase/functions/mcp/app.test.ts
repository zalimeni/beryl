// Smoke tests for the mcp function's wiring. The request logic is tested by
// Vitest in packages/core. These run under Deno with a fake fetch, so no
// request leaves the machine.

import { assertEquals, assertThrows } from 'jsr:@std/assert@1';
import { createApp } from './app.ts';

const ENV: Record<string, string> = {
  SUPABASE_URL: 'https://project.example.test',
  SUPABASE_ANON_KEY: 'test-publishable-key',
};

const env = (values: Record<string, string>) => ({ get: (name: string) => values[name] });

const noNetwork: typeof fetch = () => Promise.reject(new Error('unexpected network call'));

Deno.test('a POST with no token gets 401 and a sign-in challenge', async () => {
  const handler = createApp(env(ENV), noNetwork);
  const response = await handler(
    new Request('https://project.example.test/functions/v1/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    }),
  );
  assertEquals(response.status, 401);
  const challenge = response.headers.get('www-authenticate') ?? '';
  assertEquals(challenge.startsWith('Bearer'), true);
  await response.body?.cancel();
});

Deno.test('a missing SUPABASE_URL throws at start', () => {
  assertThrows(() => createApp(env({ SUPABASE_ANON_KEY: 'k' }), noNetwork), Error, 'SUPABASE_URL');
});

Deno.test('a fix_lines call with no token gets 401 and saves nothing', async () => {
  const handler = createApp(env(ENV), noNetwork);
  const response = await handler(
    new Request('https://project.example.test/functions/v1/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'fix_lines', arguments: { fixes: [] } },
      }),
    }),
  );
  // noNetwork would throw if the handler reached the database.
  assertEquals(response.status, 401);
  await response.body?.cancel();
});
