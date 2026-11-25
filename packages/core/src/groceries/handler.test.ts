import { describe, expect, it } from 'vitest';
import {
  createGrocerySyncHandler,
  buildUrl,
  parseDelivered,
  parseDeliveredV2,
  REQUEST_LIMITS,
  type RpcResult,
  type SyncFunction,
} from './handler';
import { hashDeviceToken } from './token';

// A made-up token with the right shape. Not a real token.
const TOKEN = `bgs_${'A'.repeat(43)}`;
const BASE = 'https://functions.example.test/functions/v1/grocery-sync';
const ID_1 = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const ID_2 = '7a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d';

const COUNTS = {
  added: 1,
  reopened: 0,
  renamed: 0,
  removed: 0,
  bought: 2,
  delivered: 1,
  open: 3,
  completed: 2,
};

interface Call {
  fn: SyncFunction;
  args: Record<string, unknown>;
}

function setup(
  answer: (fn: SyncFunction) => RpcResult = defaultAnswer,
  options: { appUrl?: string | null } = {},
) {
  const calls: Call[] = [];
  const logs: unknown[] = [];
  const handler = createGrocerySyncHandler({
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      return answer(fn);
    },
    now: () => new Date('2026-11-15T12:00:00Z'),
    appUrl: 'appUrl' in options ? options.appUrl : APP_URL,
    logError: (event, fields) => logs.push({ event, fields }),
  });
  return { handler, calls, logs };
}

const APP_URL = 'https://app.example.test';

const V2_COUNTS = {
  list: 'Groceries',
  listChanged: false,
  seen: 2,
  delivered: 1,
  bought: 1,
  removed: 0,
  unknown: 0,
  open: 4,
};

const V2_ITEM = {
  id: ID_1,
  title: 'Onions · 3',
  notes: 'via Beryl · Chilli',
  urlPath: `/plan?line=${ID_1}`,
};

function defaultAnswer(fn: SyncFunction): RpcResult {
  if (fn === 'grocery_sync_pull_v2') return { ok: true, data: { items: [V2_ITEM], more: false } };
  if (fn === 'grocery_sync_push_v2') return { ok: true, data: V2_COUNTS };
  return fn === 'grocery_sync_pull'
    ? { ok: true, data: { items: [{ id: ID_1, title: 'Milk' }], more: false } }
    : { ok: true, data: COUNTS };
}

function post(path: string, body?: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${BASE}${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${TOKEN}`, ...headers },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function read(response: Response) {
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

describe('pull', () => {
  it('returns pending items as items, ids, and titles', async () => {
    const { handler, calls } = setup();
    const { status, body } = await read(await handler(post('/v1/pull')));
    expect(status).toBe(200);
    expect(body).toEqual({
      version: 1,
      ok: true,
      summary: 'Beryl: 1 item to add.',
      count: 1,
      more: false,
      items: [{ id: ID_1, title: 'Milk' }],
      ids: [ID_1],
      titles: ['Milk'],
    });
    expect(calls).toEqual([
      {
        fn: 'grocery_sync_pull',
        args: { device_token_hash: await hashDeviceToken(TOKEN), max_items: REQUEST_LIMITS.pull },
      },
    ]);
  });

  it.each([undefined, '', '{}', '{"anything": 1}'])('accepts the body %j', async (body) => {
    const { handler } = setup();
    expect((await handler(post('/v1/pull', body))).status).toBe(200);
  });
});

describe('push', () => {
  it('cleans the snapshot, passes acks, and returns counts with a summary', async () => {
    const { handler, calls } = setup();
    const { status, body } = await read(
      await handler(
        post('/v1/push', {
          items: [
            { title: ' Milk ' },
            { title: 'milk' },
            { title: 'Eggs', completed: true, completedAt: '2026-11-14T09:00:00Z' },
            { title: '' },
          ],
          delivered: [ID_1.toUpperCase(), 'nope', ID_1],
        }),
      ),
    );
    expect(status).toBe(200);
    expect(body).toEqual({
      version: 1,
      ok: true,
      summary:
        'Beryl: 1 new, 2 bought, 1 added from Beryl. 3 on the list. 1 item had no title and was skipped.',
      ...COUNTS,
      skipped: 1,
    });
    expect(calls[0]?.args).toEqual({
      device_token_hash: await hashDeviceToken(TOKEN),
      entries: [
        {
          key: 't:milk',
          title: 'Milk',
          norm: 'milk',
          notes: null,
          completed: false,
          completed_at: null,
        },
        {
          key: 't:eggs',
          title: 'Eggs',
          norm: 'eggs',
          notes: null,
          completed: true,
          completed_at: '2026-11-14T09:00:00.000Z',
        },
      ],
      delivered: [ID_1],
    });
  });

  it('treats a missing items field as an empty list', async () => {
    const { handler, calls } = setup();
    expect((await handler(post('/v1/push', {}))).status).toBe(200);
    expect(calls[0]?.args.entries).toEqual([]);
  });
});

describe('errors', () => {
  it.each<[string, () => Request, number, string]>([
    ['unknown path', () => post('/v3/push', {}), 404, 'not_found'],
    ['bare function path', () => post('', {}), 404, 'not_found'],
    ['GET', () => new Request(`${BASE}/v1/pull`), 405, 'method_not_allowed'],
    ['no token', () => post('/v1/pull', {}, { authorization: '' }), 401, 'unauthorized'],
    [
      'a Supabase JWT instead of a device token',
      () => post('/v1/pull', {}, { authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.e30.sig' }),
      401,
      'unauthorized',
    ],
    ['body not JSON', () => post('/v1/push', '{items:'), 400, 'bad_request'],
    ['body a list', () => post('/v1/push', '[]'), 400, 'bad_request'],
    ['items not a list', () => post('/v1/push', { items: 'Milk' }), 400, 'bad_request'],
    [
      'too many items',
      () => post('/v1/push', { items: Array.from({ length: 501 }, () => 'x') }),
      413,
      'too_large',
    ],
    [
      'too many acks',
      () => post('/v1/push', { delivered: Array.from({ length: 101 }, () => ID_1) }),
      400,
      'bad_request',
    ],
    [
      'body over the byte limit',
      () => post('/v1/push', `{"items": ["${'x'.repeat(REQUEST_LIMITS.bodyBytes)}"]}`),
      413,
      'too_large',
    ],
    [
      'declared length over the limit',
      () => post('/v1/push', '{}', { 'content-length': String(REQUEST_LIMITS.bodyBytes + 1) }),
      413,
      'too_large',
    ],
  ])('%s gives %i %s', async (_name, request, status, error) => {
    const { handler, calls } = setup();
    const response = await handler(request());
    const body = (await response.json()) as Record<string, unknown>;
    expect(response.status).toBe(status);
    expect(body).toMatchObject({ version: 1, ok: false, error });
    expect(typeof body.summary).toBe('string');
    expect(calls).toEqual([]);
  });

  it.each<[string, RpcResult, number, string]>([
    ['unknown or revoked device', { ok: false, code: '28000' }, 401, 'unauthorized'],
    ['rejected snapshot', { ok: false, code: '22023' }, 400, 'bad_request'],
    ['other database error', { ok: false, code: '57014' }, 500, 'server_error'],
    ['no error code', { ok: false, code: null }, 500, 'server_error'],
    ['unexpected data', { ok: true, data: 'surprise' }, 500, 'server_error'],
  ])('%s from the database gives %i', async (_name, result, status, error) => {
    for (const path of ['/v1/pull', '/v1/push']) {
      const { handler } = setup(() => result);
      const { status: got, body } = await read(await handler(post(path, {})));
      expect(got).toBe(status);
      expect(body).toMatchObject({ ok: false, error });
    }
  });

  it('answers a bad token and a revoked token the same way', async () => {
    const revoked = await read(
      await setup(() => ({ ok: false, code: '28000' })).handler(post('/v1/pull')),
    );
    const malformed = await read(
      await setup().handler(post('/v1/pull', undefined, { authorization: 'Bearer x' })),
    );
    expect(revoked).toEqual(malformed);
  });

  it('logs no token or item text', async () => {
    const { handler, logs } = setup(() => ({ ok: false, code: 'XX000' }));
    await handler(post('/v1/push', { items: ['Secret sauce'] }));
    expect(logs).toHaveLength(1);
    expect(JSON.stringify(logs)).not.toMatch(/bgs_|Secret sauce|[0-9a-f]{64}/);
  });

  it('logs no token or item text on a v2 push failure', async () => {
    const { handler, logs } = setup(() => ({ ok: false, code: 'XX000' }));
    const request = {
      list: LIST,
      scope: 'marked',
      items: [{ title: 'Secret sauce', notes: 'via Beryl', url: `/plan?line=${ID_1}` }],
    };
    expect((await handler(post('/v2/push', request))).status).toBe(500);
    expect(logs).toHaveLength(1);
    expect(JSON.stringify(logs)).not.toMatch(/bgs_|Secret sauce|[0-9a-f]{64}/);
  });

  it('sets no CORS header and asks clients not to cache', async () => {
    const response = await setup().handler(post('/v1/pull'));
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
});

describe('parseDelivered', () => {
  it.each<[unknown, string[]]>([
    [undefined, []],
    [null, []],
    ['', []],
    [ID_1, [ID_1]],
    [
      [ID_1, ID_2, ID_1],
      [ID_1, ID_2],
    ],
    [
      [ID_2.toUpperCase(), ` ${ID_1} `],
      [ID_2, ID_1],
    ],
    [['not-an-id', 7, null, ID_1], [ID_1]],
  ])('%j gives %j', (input, expected) => {
    expect(parseDelivered(input)).toEqual(expected);
  });
});

const LIST = 'Groceries';
const MARKED = { title: 'Onions', notes: 'via Beryl', url: `${APP_URL}/plan?line=${ID_1}` };

describe('v2 pull', () => {
  it('returns full URLs built from the app URL', async () => {
    const { handler, calls } = setup();
    const { status, body } = await read(await handler(post('/v2/pull')));
    const url = `${APP_URL}/plan?line=${ID_1}`;
    expect(status).toBe(200);
    expect(body).toEqual({
      version: 2,
      ok: true,
      summary: 'Beryl: 1 to add.',
      count: 1,
      more: false,
      items: [{ id: ID_1, title: 'Onions · 3', notes: 'via Beryl · Chilli', url }],
      ids: [ID_1],
      titles: ['Onions · 3'],
      notes: ['via Beryl · Chilli'],
      urls: [url],
    });
    expect(calls).toEqual([
      {
        fn: 'grocery_sync_pull_v2',
        args: { p_token_hash: await hashDeviceToken(TOKEN), p_max_items: REQUEST_LIMITS.pull },
      },
    ]);
  });

  it.each<[string, string | null | undefined, string]>([
    ['a base URL', 'https://app.example.test', `https://app.example.test/plan?line=${ID_1}`],
    [
      'a base URL with a slash',
      'https://app.example.test/',
      `https://app.example.test/plan?line=${ID_1}`,
    ],
    ['no base URL', undefined, `/plan?line=${ID_1}`],
    ['a null base URL', null, `/plan?line=${ID_1}`],
    ['an empty base URL', '', `/plan?line=${ID_1}`],
  ])('with %s the url is %s', async (_name, appUrl, expected) => {
    const { handler } = setup(defaultAnswer, { appUrl });
    const { status, body } = await read(await handler(post('/v2/pull')));
    expect(status).toBe(200);
    expect(body.urls).toEqual([expected]);
    expect((body.items as { url: string }[])[0]?.url).toBe(expected);
  });

  it.each([
    [0, false, 'Beryl: nothing to add.'],
    [1, true, 'Beryl: 1 to add, and more waiting.'],
  ])('summary for %i items, more %s', async (n, more, summary) => {
    const items = Array.from({ length: n }, () => V2_ITEM);
    const { handler } = setup(() => ({ ok: true, data: { items, more } }));
    expect((await read(await handler(post('/v2/pull')))).body.summary).toBe(summary);
  });

  it.each<[string, string, string]>([
    ['a path', '/recipes/abc?line=x', 'https://app.example.test/recipes/abc?line=x'],
    ['a path with no slash', 'recipes', `https://app.example.test/plan?line=${ID_1}`],
    ['an empty path', '', `https://app.example.test/plan?line=${ID_1}`],
    ['a protocol-relative path', '//evil.test/x', `https://app.example.test/plan?line=${ID_1}`],
  ])('buildUrl with %s', (_name, path, expected) => {
    expect(buildUrl(APP_URL, path, ID_1)).toBe(expected);
  });

  it('gives 500 for an item with no path', async () => {
    const { handler } = setup(() => ({
      ok: true,
      data: { items: [{ id: ID_1, title: 'x', notes: null }], more: false },
    }));
    expect((await handler(post('/v2/pull'))).status).toBe(500);
  });

  it('leaves v1 alone when there is no app URL', async () => {
    const { handler } = setup(defaultAnswer, { appUrl: undefined });
    const { status, body } = await read(await handler(post('/v1/pull')));
    expect(status).toBe(200);
    expect(body.version).toBe(1);
  });
});

describe('v2 pull: bodies a Shortcut may send', () => {
  it.each<[string, Record<string, string>, unknown]>([
    ['no body', {}, undefined],
    ['an empty body with a JSON content type', { 'content-type': 'application/json' }, ''],
    ['{} with a JSON content type', { 'content-type': 'application/json' }, '{}'],
    ['whitespace with a JSON content type', { 'content-type': 'application/json' }, ' \n'],
  ])('accepts %s', async (_name, headers, body) => {
    const { handler } = setup();
    const { status, body: got } = await read(await handler(post('/v2/pull', body, headers)));
    expect(status).toBe(200);
    expect(got.ok).toBe(true);
  });
});

describe('v2 push: refusals', () => {
  it.each<[string, unknown, string]>([
    ['an empty body', {}, '"list" is required.'],
    [
      'empty items',
      { list: LIST, scope: 'marked', items: [] },
      'Send "allowEmpty": true to clear the list.',
    ],
    [
      'empty items and allowEmpty false',
      { list: LIST, scope: 'marked', items: [], allowEmpty: false },
      'Send "allowEmpty": true to clear the list.',
    ],
    [
      'items with no line id',
      { list: LIST, scope: 'all', items: [{ title: 'Hand edited', notes: 'via Beryl' }] },
      'No item has a Beryl line id.',
    ],
    [
      'plain titles only',
      { list: LIST, scope: 'marked', items: ['Milk', { title: 'Eggs' }] },
      'No item has a Beryl line id.',
    ],
    [
      'items that scope "all" dropped',
      { list: LIST, scope: 'all', items: [{ title: 'Hand added' }] },
      'Send "allowEmpty": true to clear the list.',
    ],
    ['a missing list, with items', { scope: 'marked', items: [MARKED] }, '"list" is required.'],
    ['a missing list, ack only', { delivered: [ID_1] }, '"list" is required.'],
    ['a blank list', { list: '  ', delivered: [] }, '"list" is required.'],
    [
      'a long list',
      { list: 'x'.repeat(101), delivered: [] },
      '"list" must be at most 100 characters.',
    ],
    ['no scope', { list: LIST, items: [MARKED] }, '"scope" must be "marked" or "all".'],
    [
      'a bad scope',
      { list: LIST, scope: 'some', items: [MARKED] },
      '"scope" must be "marked" or "all".',
    ],
    ['items not a list', { list: LIST, scope: 'marked', items: 'Milk' }, '"items" must be a list.'],
    ['delivered a number', { list: LIST, delivered: 7 }, '"delivered" must be a list or text.'],
    [
      'too many delivered ids',
      {
        list: LIST,
        delivered: Array.from(
          { length: 101 },
          (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
        ),
      },
      'Acknowledge at most 100 items at once.',
    ],
  ])('%s gives 400 and never reaches the database', async (_name, request, detail) => {
    const { handler, calls } = setup();
    const { status, body } = await read(await handler(post('/v2/push', request)));
    expect(status).toBe(400);
    expect(body).toMatchObject({ version: 2, ok: false, error: 'bad_request', detail });
    expect(calls).toEqual([]);
  });

  it('gives 413 for too many items', async () => {
    const { handler } = setup();
    const items = Array.from({ length: 501 }, () => MARKED);
    expect((await handler(post('/v2/push', { list: LIST, scope: 'marked', items }))).status).toBe(
      413,
    );
  });
});

describe('v2 push: full form', () => {
  it('passes cleaned items and returns the counts', async () => {
    const { handler, calls } = setup();
    const { status, body } = await read(
      await handler(
        post('/v2/push', {
          list: ` ${LIST} `,
          scope: 'marked',
          items: [
            { ...MARKED, title: ' Onions  · 3 ' },
            {
              title: 'Milk',
              url: `/recipes/r?line=${ID_2.toUpperCase()}`,
              completed: 'Yes',
              completedAt: '2026-11-14T09:00:00Z',
            },
          ],
          delivered: [{ line: ID_1, reminderId: 'abc' }],
        }),
      ),
    );
    expect(status).toBe(200);
    expect(body).toEqual({
      version: 2,
      ok: true,
      summary: 'Beryl: 1 bought, 1 added. 4 on the list.',
      ...V2_COUNTS,
      ignored: 0,
      skipped: 0,
    });
    expect(calls).toEqual([
      {
        fn: 'grocery_sync_push_v2',
        args: {
          p_token_hash: await hashDeviceToken(TOKEN),
          p_list: LIST,
          p_items: [
            { line: ID_1, title: 'Onions · 3', completed: null, completedAt: null },
            { line: ID_2, title: 'Milk', completed: true, completedAt: '2026-11-14T09:00:00.000Z' },
          ],
          p_delivered: [ID_1],
        },
      },
    ]);
  });

  it('reaches the database with empty items and allowEmpty', async () => {
    const { handler, calls } = setup();
    const request = { list: LIST, scope: 'marked', items: [], allowEmpty: true };
    expect((await handler(post('/v2/push', request))).status).toBe(200);
    expect(calls[0]?.args).toMatchObject({ p_items: [], p_delivered: [] });
  });

  it('lets items with no line id through with allowEmpty', async () => {
    const { handler, calls } = setup();
    const request = { list: LIST, scope: 'marked', items: ['Milk'], allowEmpty: true };
    expect((await handler(post('/v2/push', request))).status).toBe(200);
    expect(calls[0]?.args.p_items).toEqual([
      { line: 'x:0', title: 'Milk', completed: null, completedAt: null },
    ]);
  });

  it('with scope "all" drops unmarked items and counts them as ignored', async () => {
    const { handler, calls, logs } = setup();
    const { body } = await read(
      await handler(
        post('/v2/push', {
          list: LIST,
          scope: 'all',
          items: [
            { title: 'Secret hand-added thing', notes: 'my own note' },
            { title: 'Another one' },
            MARKED,
            { title: 'By notes only', notes: 'via Beryl · Dal' },
          ],
        }),
      ),
    );
    expect(body.ignored).toBe(2);
    const sent = calls[0]?.args.p_items as { line: string; title: string }[];
    expect(sent.map((item) => item.title)).toEqual(['Onions', 'By notes only']);
    expect(JSON.stringify(calls)).not.toMatch(/Secret|Another|my own note/);
    expect(JSON.stringify(logs)).not.toMatch(/Secret|Another|my own note/);
  });

  it('passes a marked item with no line id as unknown, and keeps a blank title with a line id', async () => {
    const { handler, calls } = setup();
    await handler(
      post('/v2/push', {
        list: LIST,
        scope: 'all',
        items: [
          { title: 'Hand edited', notes: 'via Beryl' },
          { title: '  ', url: `/plan?line=${ID_2}` },
          { title: '', notes: 'via Beryl' },
        ],
      }),
    );
    expect(calls[0]?.args.p_items).toEqual([
      { line: 'x:0', title: 'Hand edited', completed: null, completedAt: null },
      { line: ID_2, title: '', completed: null, completedAt: null },
    ]);
  });

  it('retries once on a deadlock, then answers 500', async () => {
    let n = 0;
    const once = setup((fn) =>
      fn === 'grocery_sync_push_v2' && n++ === 0 ? { ok: false, code: '40P01' } : defaultAnswer(fn),
    );
    expect((await once.handler(post('/v2/push', { list: LIST, delivered: [] }))).status).toBe(200);
    expect(once.calls).toHaveLength(2);
    const always = setup(() => ({ ok: false, code: '40P01' }));
    expect((await always.handler(post('/v2/push', { list: LIST, delivered: [] }))).status).toBe(
      500,
    );
    expect(always.calls).toHaveLength(2);
  });
});

describe('v2 push: acknowledge only', () => {
  it.each<[string, unknown, string[]]>([
    ['an array of ids', [ID_1, ID_2], [ID_1, ID_2]],
    ['an array of objects', [{ line: ID_1, reminderId: 'r' }, { line: ID_2 }], [ID_1, ID_2]],
    ['a newline string', `${ID_1}\n${ID_2}`, [ID_1, ID_2]],
    ['a CRLF string', `${ID_1}\r\n${ID_2}\r\n`, [ID_1, ID_2]],
    ['a comma string', `${ID_1},${ID_2}`, [ID_1, ID_2]],
    ['a space string', `${ID_1} ${ID_2}`, [ID_1, ID_2]],
    ['a string with junk', `${ID_1}\nhello, 12 ${ID_2.toUpperCase()} nope`, [ID_1, ID_2]],
    ['duplicates', `${ID_1}\n${ID_1.toUpperCase()}\n${ID_2}\n${ID_1}`, [ID_1, ID_2]],
    ['array duplicates and junk', [ID_1, ID_1, 'x', 4, null, {}], [ID_1]],
    ['an empty array', [], []],
    ['missing', undefined, []],
    ['an empty string', '', []],
    ['a blank string', ' \n ', []],
    ['null', null, []],
  ])('delivered as %s calls the database with null items', async (_name, delivered, ids) => {
    const { handler, calls } = setup();
    const { status, body } = await read(await handler(post('/v2/push', { list: LIST, delivered })));
    expect(status).toBe(200);
    expect(body).toMatchObject({
      version: 2,
      ok: true,
      summary: 'Beryl: 1 added. 4 on the list.',
      ignored: 0,
    });
    expect(calls).toEqual([
      {
        fn: 'grocery_sync_push_v2',
        args: {
          p_token_hash: await hashDeviceToken(TOKEN),
          p_list: LIST,
          p_items: null,
          p_delivered: ids,
        },
      },
    ]);
  });

  it('needs no scope', async () => {
    const { handler } = setup();
    expect((await handler(post('/v2/push', { list: LIST, delivered: [ID_1] }))).status).toBe(200);
  });

  it('applies the limit after parsing', async () => {
    const ids = Array.from(
      { length: 100 },
      (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    );
    const { handler } = setup();
    const junk = `${ids.join('\n')}\n${'junk\n'.repeat(50)}`;
    expect((await handler(post('/v2/push', { list: LIST, delivered: junk }))).status).toBe(200);
    expect(
      (await handler(post('/v2/push', { list: LIST, delivered: `${junk}${ID_1}` }))).status,
    ).toBe(400);
  });

  it('parseDeliveredV2 reads missing as none', () => {
    expect(parseDeliveredV2(undefined)).toEqual([]);
  });
});

describe('v2 push: the rpc body', () => {
  // PostgREST finds a function with no defaults only when every argument is
  // in the body. JSON.stringify drops undefined, so each key must hold a
  // value or null.
  it.each<[string, unknown]>([
    ['the full form', { list: LIST, scope: 'marked', items: [MARKED] }],
    [
      'the full form, empty with allowEmpty',
      { list: LIST, scope: 'all', items: [], allowEmpty: true },
    ],
    ['acknowledge only', { list: LIST, delivered: [ID_1] }],
    ['acknowledge only, empty', { list: LIST, delivered: '' }],
    ['acknowledge only, null', { list: LIST, delivered: null }],
  ])('has all four keys in %s', async (_name, request) => {
    const { handler, calls } = setup();
    expect((await handler(post('/v2/push', request))).status).toBe(200);
    const sent = JSON.parse(JSON.stringify(calls[0]?.args)) as Record<string, unknown>;
    expect(Object.keys(sent).sort()).toEqual(['p_delivered', 'p_items', 'p_list', 'p_token_hash']);
  });
});

describe('v2 errors', () => {
  it.each<[string, RpcResult, number, string]>([
    [
      'an unknown, revoked, or non-sync device (28000)',
      { ok: false, code: '28000' },
      401,
      'unauthorized',
    ],
    ['bad input (22023)', { ok: false, code: '22023' }, 400, 'bad_request'],
    ['another database error', { ok: false, code: '57014' }, 500, 'server_error'],
    ['unexpected data', { ok: true, data: 'surprise' }, 500, 'server_error'],
  ])('%s gives %i', async (_name, result, status, error) => {
    for (const [path, body] of [
      ['/v2/pull', {}],
      ['/v2/push', { list: LIST, delivered: [] }],
    ] as const) {
      const { handler } = setup(() => result);
      const got = await read(await handler(post(path, body)));
      expect(got.status).toBe(status);
      expect(got.body).toMatchObject({ version: 2, ok: false, error });
    }
  });

  it.each<[string, () => Request, number]>([
    ['GET', () => new Request(`${BASE}/v2/pull`), 405],
    ['no token', () => post('/v2/push', {}, { authorization: '' }), 401],
  ])('%s gives %i with version 2', async (_name, request, status) => {
    const { handler, calls } = setup();
    const got = await read(await handler(request()));
    expect(got.status).toBe(status);
    expect(got.body.version).toBe(2);
    expect(calls).toEqual([]);
  });
});
