import { describe, expect, it } from 'vitest';
import {
  createGrocerySyncHandler,
  parseDelivered,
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

function setup(answer: (fn: SyncFunction) => RpcResult = defaultAnswer) {
  const calls: Call[] = [];
  const logs: unknown[] = [];
  const handler = createGrocerySyncHandler({
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      return answer(fn);
    },
    now: () => new Date('2026-11-15T12:00:00Z'),
    logError: (event, fields) => logs.push({ event, fields }),
  });
  return { handler, calls, logs };
}

function defaultAnswer(fn: SyncFunction): RpcResult {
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
    ['unknown path', () => post('/v2/push', {}), 404, 'not_found'],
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
