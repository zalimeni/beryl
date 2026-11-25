// GENERATED from packages/core/src/groceries/handler.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// The HTTP side of the grocery-sync Edge Function, as a plain
// `Request -> Response` function. It uses only web-standard APIs, so it runs
// the same in Deno (the Edge Function) and in Node (the tests). The database
// call is passed in, so this file does no I/O of its own.
//
// Contract v1 (removed by #300) and v2, in short (docs/grocery-sync.md has
// the full text):
//
//   POST .../v1/pull   body: {} or empty
//   POST .../v1/push   body: {"items": [...], "delivered": ["<id>", ...]}
//   POST .../v2/pull   body: {} or empty
//   POST .../v2/push   body: {"list", "scope", "items", "delivered"}
//                      or, to acknowledge only: {"list", "delivered"}
//   Authorization: Bearer <device token>
//
// Every response is JSON with `ok`, `version`, and a one-line `summary`.

import { cleanTextLine } from './html-text.ts';
import { prepareSnapshot, preparePush, SNAPSHOT_LIMITS } from './snapshot.ts';
import { pullSummary, pushSummary, type PushCounts } from './summary.ts';
import { pullSummaryV2, pushSummaryV2 } from './summary.ts';
import { bearerToken, hashDeviceToken } from './token.ts';

export const SYNC_VERSION = 1;

/** The version that the v2 routes report. */
export const SYNC_VERSION_V2 = 2;

/** Limits on one request. */
export const REQUEST_LIMITS = {
  /** Largest request body, in bytes. */
  bodyBytes: 256 * 1024,
  /** Most queue ids acknowledged in one push. */
  delivered: 100,
  /** Longest `list` name, after cleaning. */
  list: 100,
  /** Most queue items returned by one pull. */
  pull: 100,
} as const;

export type SyncFunction =
  'grocery_sync_pull' | 'grocery_sync_push' | 'grocery_sync_pull_v2' | 'grocery_sync_push_v2';

/** What the database call returns: data, or an error with a Postgres code. */
export type RpcResult =
  | { readonly ok: true; readonly data: unknown }
  | { readonly ok: false; readonly code: string | null };

export interface SyncDeps {
  rpc(fn: SyncFunction, args: Record<string, unknown>): Promise<RpcResult>;
  now(): Date;
  /**
   * The web app's base URL, with no trailing slash. The v2 pull builds full
   * URLs from it. When it is missing, the v2 pull returns paths instead.
   */
  appUrl?: string | null;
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
  not_found: 'Beryl: unknown sync address. Check the URL ends in /pull or /push.',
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
  version = SYNC_VERSION,
): Response {
  return new Response(JSON.stringify({ version, ...body }), {
    status,
    headers: { ...JSON_HEADERS, ...extra },
  });
}

function fail(code: ErrorCode, detail?: string, version = SYNC_VERSION): Response {
  const extra: Record<string, string> = {};
  if (code === 'method_not_allowed') extra.allow = 'POST';
  if (code === 'unauthorized') extra['www-authenticate'] = 'Bearer';
  return json(
    ERROR_STATUS[code],
    { ok: false, error: code, summary: ERROR_SUMMARY[code], ...(detail ? { detail } : {}) },
    extra,
    version,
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

const V2_DETAIL_EMPTY = 'Send "allowEmpty": true to clear the list.';
const V2_DETAIL_NO_LINE = 'No item has a Beryl line id.';

/** A text value is split on newlines, commas, and spaces (a Shortcuts list in a text field). */
const DELIVERED_SEPARATORS = /[\s,]+/;

function lineIdOf(entry: unknown): string | null {
  const value =
    typeof entry === 'object' && entry !== null && !Array.isArray(entry)
      ? (entry as Record<string, unknown>).line
      : entry;
  if (typeof value !== 'string') return null;
  const id = value.trim().toLowerCase();
  return UUID.test(id) ? id : null;
}

/**
 * Read `delivered` for v2. It is a list or one text. A list holds line ids as
 * text, or `{ "line", "reminderId" }`. A text is split on newlines, commas,
 * and spaces. Only uuids are kept, in lowercase, with no repeats. The limit
 * applies after this.
 */
export function parseDeliveredV2(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  let entries: unknown[];
  if (typeof value === 'string') entries = value.split(DELIVERED_SEPARATORS);
  else if (Array.isArray(value)) entries = value;
  else throw new RequestError('bad_request', '"delivered" must be a list or text.');

  const ids = [...new Set(entries.map(lineIdOf).filter((id): id is string => id !== null))];
  if (ids.length > REQUEST_LIMITS.delivered) {
    throw new RequestError(
      'bad_request',
      `Acknowledge at most ${REQUEST_LIMITS.delivered} items at once.`,
    );
  }
  return ids;
}

/** Turn a stored path into a full URL, or leave it as a path when there is no base. */
export function buildUrl(appUrl: string | null | undefined, urlPath: string, id: string): string {
  const path = urlPath.startsWith('/') && !urlPath.startsWith('//') ? urlPath : `/plan?line=${id}`;
  const base = (appUrl ?? '').replace(/\/+$/, '');
  return `${base}${path}`;
}

interface PulledItemV2 {
  id: string;
  title: string;
  notes: string | null;
  urlPath: string;
}

function isPullDataV2(data: unknown): data is { items: PulledItemV2[]; more: boolean } {
  if (!isPullData(data)) return false;
  return data.items.every((raw) => {
    const item = raw as unknown as Record<string, unknown>;
    return (
      typeof item.id === 'string' &&
      typeof item.title === 'string' &&
      (item.notes === null || typeof item.notes === 'string') &&
      typeof item.urlPath === 'string'
    );
  });
}

async function pullV2(hash: string, deps: SyncDeps): Promise<Response> {
  const result = await deps.rpc('grocery_sync_pull_v2', {
    p_token_hash: hash,
    p_max_items: REQUEST_LIMITS.pull,
  });
  if (!result.ok) rpcFailure('grocery_sync_pull_v2', result, deps);
  if (!isPullDataV2(result.data)) {
    deps.logError('grocery-sync pull returned an unexpected shape', {});
    throw new RequestError('server_error');
  }
  const { more } = result.data;
  const items = result.data.items.map((item) => ({
    id: item.id,
    title: item.title,
    notes: item.notes ?? '',
    url: buildUrl(deps.appUrl, item.urlPath, item.id),
  }));
  return json(
    200,
    {
      ok: true,
      summary: pullSummaryV2(items.length, more),
      count: items.length,
      more,
      items,
      ids: items.map((item) => item.id),
      titles: items.map((item) => item.title),
      notes: items.map((item) => item.notes),
      urls: items.map((item) => item.url),
    },
    {},
    SYNC_VERSION_V2,
  );
}

function count(record: Record<string, unknown>, key: string): number {
  const value = record[key];
  return typeof value === 'number' ? value : 0;
}

/** Read the v2 push result. Only `list`, `listChanged`, `delivered`, and `open` must be there. */
function readPushResultV2(data: unknown): Record<string, unknown> | null {
  if (typeof data !== 'object' || data === null) return null;
  const record = data as Record<string, unknown>;
  const ok =
    typeof record.list === 'string' &&
    typeof record.listChanged === 'boolean' &&
    typeof record.delivered === 'number' &&
    typeof record.open === 'number';
  return ok ? record : null;
}

/** Read `list`: required text, cleaned, 1 to 100 characters. */
function parseList(value: unknown): string {
  const list = typeof value === 'string' ? cleanTextLine(value) : '';
  if (list === '') throw new RequestError('bad_request', '"list" is required.');
  if (Array.from(list).length > REQUEST_LIMITS.list) {
    throw new RequestError(
      'bad_request',
      `"list" must be at most ${REQUEST_LIMITS.list} characters.`,
    );
  }
  return list;
}

interface PushPlan {
  /** Null for the acknowledge-only form. */
  items: unknown[] | null;
  ignored: number;
  skipped: number;
}

/**
 * Check and clean `items` and `scope`. A body with no `items` only
 * acknowledges, even with no `delivered` either: iOS may drop an empty field,
 * and the acknowledge-only form never removes anything.
 */
function planPush(body: Record<string, unknown>, deps: SyncDeps): PushPlan {
  if (body.items === undefined) return { items: null, ignored: 0, skipped: 0 };
  if (body.scope !== 'marked' && body.scope !== 'all') {
    throw new RequestError('bad_request', '"scope" must be "marked" or "all".');
  }
  if (!Array.isArray(body.items)) {
    throw new RequestError('bad_request', '"items" must be a list.');
  }
  if (body.items.length > SNAPSHOT_LIMITS.items) {
    throw new RequestError('too_large', `Send at most ${SNAPSHOT_LIMITS.items} items.`);
  }
  const prepared = preparePush(body.items, body.scope, deps.now());
  // An empty list marks every Beryl line on this list as removed, so it needs
  // a sign that the phone meant it. This covers a list that scope "all"
  // emptied, too.
  if (prepared.items.length === 0 && body.allowEmpty !== true) {
    throw new RequestError('bad_request', V2_DETAIL_EMPTY);
  }
  // A list with no Beryl line id could be a Shortcut that has not set the
  // reminder URL yet. Every Beryl line on the list would then look removed.
  const hasLineId = prepared.items.some((item) => !item.line.startsWith('x:'));
  if (!hasLineId && body.allowEmpty !== true) {
    throw new RequestError('bad_request', V2_DETAIL_NO_LINE);
  }
  return { items: prepared.items, ignored: prepared.ignored, skipped: prepared.skipped };
}

async function pushV2(
  hash: string,
  body: Record<string, unknown>,
  deps: SyncDeps,
): Promise<Response> {
  const list = parseList(body.list);
  const plan = planPush(body, deps);
  const delivered = parseDeliveredV2(body.delivered);
  const args = { p_token_hash: hash, p_list: list, p_items: plan.items, p_delivered: delivered };

  let result = await deps.rpc('grocery_sync_push_v2', args);
  // A rare deadlock with an admin deleting a catalog ingredient: try once more.
  if (!result.ok && result.code === '40P01') result = await deps.rpc('grocery_sync_push_v2', args);
  if (!result.ok) rpcFailure('grocery_sync_push_v2', result, deps);
  const data = readPushResultV2(result.data);
  if (data === null) {
    deps.logError('grocery-sync push returned an unexpected shape', {});
    throw new RequestError('server_error');
  }
  const counts = {
    delivered: count(data, 'delivered'),
    bought: count(data, 'bought'),
    removed: count(data, 'removed'),
    open: count(data, 'open'),
  };
  return json(
    200,
    {
      ok: true,
      summary: pushSummaryV2(counts, plan.items === null, plan.skipped),
      list: data.list,
      listChanged: data.listChanged,
      seen: count(data, 'seen'),
      delivered: counts.delivered,
      bought: counts.bought,
      removed: counts.removed,
      unknown: count(data, 'unknown'),
      ignored: plan.ignored,
      skipped: plan.skipped,
      open: counts.open,
    },
    {},
    SYNC_VERSION_V2,
  );
}

const ROUTE = /\/v([12])\/(pull|push)\/?$/;

/** Build the request handler. */
export function createGrocerySyncHandler(deps: SyncDeps): (request: Request) => Promise<Response> {
  return async (request) => {
    let version = SYNC_VERSION;
    try {
      const match = ROUTE.exec(new URL(request.url).pathname);
      if (match === null) return fail('not_found');
      const v2 = match[1] === '2';
      const route = match[2];
      if (v2) version = SYNC_VERSION_V2;
      if (request.method !== 'POST') return fail('method_not_allowed', undefined, version);

      // Check the token's shape before reading the body. The database check
      // comes later, with the call itself. Every failure looks the same.
      const token = bearerToken(request.headers.get('authorization'));
      if (token === null) return fail('unauthorized', undefined, version);

      const body = parseObject(await readBody(request));
      const hash = await hashDeviceToken(token);
      if (v2) return route === 'pull' ? await pullV2(hash, deps) : await pushV2(hash, body, deps);
      return route === 'pull' ? await pull(hash, deps) : await push(hash, body, deps);
    } catch (error) {
      if (error instanceof RequestError) return fail(error.code, error.detail, version);
      deps.logError('grocery-sync failed', {
        error: error instanceof Error ? error.name : 'unknown',
      });
      return fail('server_error', undefined, version);
    }
  };
}
