// GENERATED from packages/core/src/groceries/handler.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// The HTTP side of the grocery-sync Edge Function, as a plain
// `Request -> Response` function. It uses only web-standard APIs, so it runs
// the same in Deno (the Edge Function) and in Node (the tests). The database
// call is passed in, so this file does no I/O of its own.
//
// Contract v1, in short (docs/grocery-sync.md has the full text):
//
//   POST .../v1/pull   body: {} or empty
//   POST .../v1/push   body: {"items": [...], "delivered": ["<id>", ...]}
//   Authorization: Bearer <device token>
//
// Every response is JSON with `ok`, `version`, and a one-line `summary`.

import { prepareSnapshot, SNAPSHOT_LIMITS } from './snapshot.ts';
import { pullSummary, pushSummary, type PushCounts } from './summary.ts';
import { bearerToken, hashDeviceToken } from './token.ts';

export const SYNC_VERSION = 1;

/** Limits on one request. */
export const REQUEST_LIMITS = {
  /** Largest request body, in bytes. */
  bodyBytes: 256 * 1024,
  /** Most queue ids acknowledged in one push. */
  delivered: 100,
  /** Most queue items returned by one pull. */
  pull: 100,
} as const;

export type SyncFunction = 'grocery_sync_pull' | 'grocery_sync_push';

/** What the database call returns: data, or an error with a Postgres code. */
export type RpcResult =
  | { readonly ok: true; readonly data: unknown }
  | { readonly ok: false; readonly code: string | null };

export interface SyncDeps {
  rpc(fn: SyncFunction, args: Record<string, unknown>): Promise<RpcResult>;
  now(): Date;
  /** Log an unexpected failure. Never pass a token or item text. */
  logError(event: string, fields: Record<string, string | number | null>): void;
}

type ErrorCode =
  | 'unauthorized'
  | 'bad_request'
  | 'not_found'
  | 'method_not_allowed'
  | 'too_large'
  | 'server_error';

const ERROR_STATUS: Readonly<Record<ErrorCode, number>> = {
  unauthorized: 401,
  bad_request: 400,
  not_found: 404,
  method_not_allowed: 405,
  too_large: 413,
  server_error: 500,
};

const ERROR_SUMMARY: Readonly<Record<ErrorCode, string>> = {
  unauthorized: 'Beryl: this device is not allowed to sync. Check its token.',
  bad_request: 'Beryl: the sync request was not understood.',
  not_found: 'Beryl: unknown sync address. Check the URL ends in /v1/pull or /v1/push.',
  method_not_allowed: 'Beryl: use POST to sync.',
  too_large: 'Beryl: the list is too large to sync.',
  server_error: 'Beryl: sync failed. Try again later.',
};

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
};

function json(
  status: number,
  body: Record<string, unknown>,
  extra: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify({ version: SYNC_VERSION, ...body }), {
    status,
    headers: { ...JSON_HEADERS, ...extra },
  });
}

function fail(code: ErrorCode, detail?: string): Response {
  const extra: Record<string, string> = {};
  if (code === 'method_not_allowed') extra.allow = 'POST';
  if (code === 'unauthorized') extra['www-authenticate'] = 'Bearer';
  return json(
    ERROR_STATUS[code],
    { ok: false, error: code, summary: ERROR_SUMMARY[code], ...(detail ? { detail } : {}) },
    extra,
  );
}

class RequestError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly detail?: string,
  ) {
    super(code);
  }
}

/** Read the body as text, refusing anything over the byte limit. */
async function readBody(request: Request): Promise<string> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > REQUEST_LIMITS.bodyBytes) throw new RequestError('too_large');
  if (request.body === null) return '';

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > REQUEST_LIMITS.bodyBytes) {
      await reader.cancel();
      throw new RequestError('too_large');
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(all);
}

/** Parse the body as a JSON object. An empty body is an empty object. */
function parseObject(text: string): Record<string, unknown> {
  if (text.trim() === '') return {};
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new RequestError('bad_request', 'The body is not valid JSON.');
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new RequestError('bad_request', 'The body must be a JSON object.');
  }
  return value as Record<string, unknown>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Read `delivered`: queue ids. Missing means none. Values that are not ids are ignored. */
export function parseDelivered(value: unknown): string[] {
  if (value === undefined || value === null || value === '') return [];
  const list = Array.isArray(value) ? value : [value];
  if (list.length > REQUEST_LIMITS.delivered) {
    throw new RequestError(
      'bad_request',
      `Acknowledge at most ${REQUEST_LIMITS.delivered} items at once.`,
    );
  }
  const ids = list
    .filter((id): id is string => typeof id === 'string')
    .map((id) => id.trim().toLowerCase())
    .filter((id) => UUID.test(id));
  return [...new Set(ids)];
}

function rpcFailure(fn: SyncFunction, result: { code: string | null }, deps: SyncDeps): never {
  if (result.code === '28000') throw new RequestError('unauthorized');
  if (result.code === '22023') throw new RequestError('bad_request');
  deps.logError('grocery-sync rpc failed', { fn, code: result.code });
  throw new RequestError('server_error');
}

interface PulledItem {
  id: string;
  title: string;
}

function isPullData(data: unknown): data is { items: PulledItem[]; more: boolean } {
  if (typeof data !== 'object' || data === null) return false;
  const { items, more } = data as Record<string, unknown>;
  return Array.isArray(items) && typeof more === 'boolean';
}

async function pull(hash: string, deps: SyncDeps): Promise<Response> {
  const result = await deps.rpc('grocery_sync_pull', {
    device_token_hash: hash,
    max_items: REQUEST_LIMITS.pull,
  });
  if (!result.ok) rpcFailure('grocery_sync_pull', result, deps);
  if (!isPullData(result.data)) {
    deps.logError('grocery-sync pull returned an unexpected shape', {});
    throw new RequestError('server_error');
  }
  const { items, more } = result.data;
  return json(200, {
    ok: true,
    summary: pullSummary(items.length, more),
    count: items.length,
    more,
    items,
    ids: items.map((item) => item.id),
    titles: items.map((item) => item.title),
  });
}

const COUNT_KEYS = [
  'added',
  'reopened',
  'renamed',
  'removed',
  'bought',
  'delivered',
  'open',
  'completed',
] as const satisfies readonly (keyof PushCounts)[];

function isPushCounts(data: unknown): data is PushCounts {
  if (typeof data !== 'object' || data === null) return false;
  const record = data as Record<string, unknown>;
  return COUNT_KEYS.every((key) => typeof record[key] === 'number');
}

async function push(
  hash: string,
  body: Record<string, unknown>,
  deps: SyncDeps,
): Promise<Response> {
  const rawItems = body.items ?? [];
  if (!Array.isArray(rawItems)) {
    throw new RequestError('bad_request', '"items" must be a list.');
  }
  if (rawItems.length > SNAPSHOT_LIMITS.items) {
    throw new RequestError('too_large', `Send at most ${SNAPSHOT_LIMITS.items} items.`);
  }
  const delivered = parseDelivered(body.delivered);
  const { entries, skipped } = prepareSnapshot(rawItems, deps.now());

  const result = await deps.rpc('grocery_sync_push', {
    device_token_hash: hash,
    entries,
    delivered,
  });
  if (!result.ok) rpcFailure('grocery_sync_push', result, deps);
  if (!isPushCounts(result.data)) {
    deps.logError('grocery-sync push returned an unexpected shape', {});
    throw new RequestError('server_error');
  }
  const counts = result.data;
  const picked = Object.fromEntries(COUNT_KEYS.map((key) => [key, counts[key]]));
  return json(200, { ok: true, summary: pushSummary(counts, skipped), ...picked, skipped });
}

const ROUTE = /\/v1\/(pull|push)\/?$/;

/** Build the request handler. */
export function createGrocerySyncHandler(deps: SyncDeps): (request: Request) => Promise<Response> {
  return async (request) => {
    try {
      const route = ROUTE.exec(new URL(request.url).pathname)?.[1];
      if (route === undefined) return fail('not_found');
      if (request.method !== 'POST') return fail('method_not_allowed');

      // Check the token's shape before reading the body. The database check
      // comes later, with the call itself. Every failure looks the same.
      const token = bearerToken(request.headers.get('authorization'));
      if (token === null) return fail('unauthorized');

      const body = parseObject(await readBody(request));
      const hash = await hashDeviceToken(token);
      return route === 'pull' ? await pull(hash, deps) : await push(hash, body, deps);
    } catch (error) {
      if (error instanceof RequestError) return fail(error.code, error.detail);
      deps.logError('grocery-sync failed', {
        error: error instanceof Error ? error.name : 'unknown',
      });
      return fail('server_error');
    }
  };
}
