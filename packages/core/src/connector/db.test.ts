import { describe, expect, it } from 'vitest';
import { createUserDb, DbError } from './db';

function fakeFetch(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { fn, calls };
}

const options = {
  supabaseUrl: 'https://ref.example.test/',
  publishableKey: 'pk',
  accessToken: 'user.jwt.token',
};

describe('createUserDb', () => {
  it('queries as the caller with the publishable key', async () => {
    const f = fakeFetch(200, [{ id: 1 }]);
    const db = createUserDb({ ...options, fetch: f.fn });
    expect(await db.select('recipe_list', new URLSearchParams({ select: 'id' }))).toEqual([
      { id: 1 },
    ]);
    expect(f.calls[0]?.url).toBe('https://ref.example.test/rest/v1/recipe_list?select=id');
    expect(f.calls[0]?.init.headers).toEqual({
      apikey: 'pk',
      authorization: 'Bearer user.jwt.token',
      accept: 'application/json',
    });
  });

  it('posts an empty object to a function', async () => {
    const f = fakeFetch(200, '2026-11-18');
    const db = createUserDb({ ...options, fetch: f.fn });
    expect(await db.rpc('household_today')).toBe('2026-11-18');
    expect(f.calls[0]?.url).toBe('https://ref.example.test/rest/v1/rpc/household_today');
    expect(f.calls[0]?.init).toMatchObject({ method: 'POST', body: '{}' });
  });

  it('posts named arguments to a function', async () => {
    const f = fakeFetch(200, 2);
    const db = createUserDb({ ...options, fetch: f.fn });
    expect(await db.rpc('fix_lines_batch', { fixes: [{ line_id: 'x' }] })).toBe(2);
    expect(f.calls[0]?.init).toMatchObject({
      method: 'POST',
      body: '{"fixes":[{"line_id":"x"}]}',
    });
  });

  it.each([
    [401, { code: 'PGRST301', message: 'JWT expired' }, 401, 'PGRST301'],
    [500, 'oops', 500, null],
  ])('turns a %i into a DbError with only status and code', async (status, body, s, code) => {
    const db = createUserDb({ ...options, fetch: fakeFetch(status, body).fn });
    const error = await db.select('recipes', new URLSearchParams()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DbError);
    expect(error).toMatchObject({ status: s, code });
  });

  it.each(['recipes;drop', '../x', 'Recipes'])('refuses the name %j', async (name) => {
    const db = createUserDb({ ...options, fetch: fakeFetch(200, []).fn });
    await expect(db.select(name, new URLSearchParams())).rejects.toThrow(/bad table name/);
  });
});
