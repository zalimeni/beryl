// GENERATED from packages/core/src/add-recipes/handler.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// The HTTP side of the recipes Edge Function, as a plain
// `Request -> Response` function. It uses only web-standard APIs, so it runs
// the same in Deno (the Edge Function) and in Node (the tests). The database
// calls and the guarded page fetch are passed in, so this file does no I/O of
// its own.
//
// Contract v1 (docs/add-recipes.md has the full text):
//
//   POST .../v1/recipes   body: {"url": "<link>", "text": "<text>",
//                                "text_source": "share" | "clipboard"}
//   Authorization: Bearer <device token>
//
// Every response is JSON with `ok`, `version`, and a one-line `summary` for
// the notification.
//
// Order of checks: route, method, token shape, body size, then one database
// call that checks the token hash, that the device is a recipes device
// whose issuer is still a member, and the per-device rate limit. Only then is any page fetched.
//
// The text is read only for an Instagram post, and only when it belongs to
// that post (it has the post's link, or the Shortcut says it was the shared
// input and not the clipboard). Any other text is kept on a To fix item.
//
// Page and clipboard text is untrusted. Only the fields read from it are
// kept. It is never logged and never put in an error.

import { buildCatalogIndex, type CatalogEntry } from './match.ts';
import { captionForDetail } from './caption-detail.ts';
import type { FetchResult } from './fetch-page.ts';
import { detectPartialRecipe } from './detect-partial.ts';
import { extractRecipeFromHtml } from './extract.ts';
import { captionFromInstagramHtml, captionToRecipe } from './instagram-caption.ts';
import {
  instagramPostOf,
  instagramPostUrlVariants,
  isInstagramShareLink,
  parseInstagramPostUrl,
  recipeMayBeInImages,
  shareLanding,
  type InstagramPostLink,
} from './instagram-export.ts';
import { bearerToken, hashDeviceToken } from './token.ts';
import { plainTextToMarkdown, readerView } from './reader-view.ts';
import { validateImportUrl } from './url-guard.ts';
import {
  checkDraft,
  DRAFT_LIMITS,
  ingredientRows,
  sourceUrlVariants,
  recipeReadingHash,
  type RecipeDraft,
} from './draft.ts';
import {
  alreadySavedSummary,
  askedSummary,
  failureItemSummary,
  replacedSummary,
  savedSummary,
  TO_FIX_SUMMARY,
  type RecipesFailReason,
} from './summary.ts';

export const RECIPES_VERSION = 1;

export const RECIPES_LIMITS = {
  /** Largest request body, in bytes. */
  bodyBytes: 64 * 1024,
  /** Longest shared link, in characters. */
  url: 2000,
  /** Longest clipboard text read, in characters. Longer text is cut. */
  text: 20_000,
  /** Clipboard text kept on a To fix item, in characters. */
  storedText: 10_000,
  /** Source data kept for a saved recipe, in characters. The database limit is the same. */
  source: 100_000,
} as const;

export type RecipesFunction =
  | 'recipes_begin'
  | 'recipes_catalog'
  | 'recipes_save_recipe'
  | 'recipes_record_import'
  | 'recipes_replace_recipe'
  | 'recipes_ask_replace'
  | 'recipes_save_source'
  | 'recipes_record_failure';

/** What the database call returns: data, or an error with a Postgres code. */
export type RpcResult =
  | { readonly ok: true; readonly data: unknown }
  | { readonly ok: false; readonly code: string | null };

export interface RecipesDeps {
  rpc(fn: RecipesFunction, args: Record<string, unknown>): Promise<RpcResult>;
  /** The guarded page fetch: SSRF checks, time and size limits. Never throws. */
  fetchPage(url: string): Promise<FetchResult>;
  /** Log an unexpected failure. Never pass a token, a link, or shared text. */
  logError(event: string, fields: Record<string, string | number | null>): void;
}

type ErrorCode =
  | 'unauthorized'
  | 'forbidden'
  | 'bad_request'
  | 'not_found'
  | 'method_not_allowed'
  | 'too_large'
  | 'rate_limited'
  | 'server_error';

const ERROR_STATUS: Readonly<Record<ErrorCode, number>> = {
  unauthorized: 401,
  forbidden: 403,
  bad_request: 400,
  not_found: 404,
  method_not_allowed: 405,
  too_large: 413,
  rate_limited: 429,
  server_error: 500,
};

const ERROR_SUMMARY: Readonly<Record<ErrorCode, string>> = {
  unauthorized: 'Beryl: this device is not allowed to share. Check its token.',
  forbidden:
    'Beryl: this device cannot add recipes. Ask an admin or editor for a new device token.',
  bad_request: 'Beryl: share a link to a recipe page.',
  not_found: 'Beryl: unknown address. Check the URL ends in /v1/recipes.',
  method_not_allowed: 'Beryl: use POST to share.',
  too_large: 'Beryl: that is too much to share at once.',
  rate_limited: 'Beryl: too many shares from this device. Try again in an hour.',
  server_error: 'Beryl: sharing failed. Try again later.',
};

/** Postgres error codes the recipes functions raise on purpose. */
const SQLSTATE = {
  deviceNotRecognised: '28000',
  /** Custom code raised by recipes_device(). Not 42501, which is any missing grant. */
  roleNotAllowed: 'BR403',
  rateLimited: '53400',
  /** A recipe or failure outside the SQL limits. */
  outsideLimits: '22023',
  /** PostgREST: no function with these argument names. */
  noSuchFunction: 'PGRST202',
} as const;

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
};

function json(
  status: number,
  body: Record<string, unknown>,
  extra: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify({ version: RECIPES_VERSION, ...body }), {
    status,
    headers: { ...JSON_HEADERS, ...extra },
  });
}

function fail(code: ErrorCode): Response {
  const extra: Record<string, string> = {};
  if (code === 'method_not_allowed') extra.allow = 'POST';
  if (code === 'unauthorized') extra['www-authenticate'] = 'Bearer';
  if (code === 'rate_limited') extra['retry-after'] = '3600';
  return json(ERROR_STATUS[code], { ok: false, error: code, summary: ERROR_SUMMARY[code] }, extra);
}

class RequestError extends Error {
  constructor(readonly code: ErrorCode) {
    super(code);
  }
}

/** Read the body as text, refusing anything over the byte limit. */
async function readBody(request: Request): Promise<string> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > RECIPES_LIMITS.bodyBytes) throw new RequestError('too_large');
  if (request.body === null) return '';

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > RECIPES_LIMITS.bodyBytes) {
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

export interface RecipesRequest {
  /** The shared link, checked by the URL guard's rules. */
  url: string;
  /** Shared or clipboard text, trimmed and cut to the limit. Empty when none. */
  text: string;
  /**
   * Where the text came from. `share` is the shared input itself; `clipboard`
   * (the default) may be old. Only Instagram posts read the text, see `readInstagram`.
   */
  textSource: TextSource;
}

export type TextSource = 'share' | 'clipboard';

const LINK_IN_TEXT = /https?:\/\/[^\s<>"']{1,2000}/i;
// Any link in a text, with or without the scheme for an Instagram address.
const LINKS_IN_TEXT = /(?:https?:\/\/)?(?:[\w-]+\.)?instagram\.com\/[^\s<>"']{1,500}/gi;

/**
 * Read `{url, text}`. When `url` is missing or blank, the first web link
 * in `text` is used, since the share sheet sometimes passes the link as
 * text. Null when there is no acceptable link.
 */
export function parseRecipesRequest(body: unknown): RecipesRequest | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const {
    url,
    text,
    text_source: source,
  } = body as {
    url?: unknown;
    text?: unknown;
    text_source?: unknown;
  };
  if (url !== undefined && url !== null && typeof url !== 'string') return null;
  if (text !== undefined && text !== null && typeof text !== 'string') return null;
  const cleanText = (text ?? '').trim().slice(0, RECIPES_LIMITS.text);
  const typed = (url ?? '').trim();
  const link = validShareLink(typed !== '' ? typed : (LINK_IN_TEXT.exec(cleanText)?.[0] ?? ''));
  if (link === null) return null;
  // Anything but a clear "share" is treated as the clipboard.
  return { url: link, text: cleanText, textSource: source === 'share' ? 'share' : 'clipboard' };
}

/**
 * A link that passes the URL guard. The share sheet sometimes passes the
 * link with words around it ("Look at this https://..."), so when the whole
 * value is not a link, the first link inside it is tried.
 */
function validShareLink(candidate: string): string | null {
  if (candidate === '') return null;
  const tries = [candidate, LINK_IN_TEXT.exec(candidate)?.[0] ?? ''];
  for (const attempt of tries) {
    if (attempt === '' || attempt.length > RECIPES_LIMITS.url) continue;
    const check = validateImportUrl(attempt);
    if (check.ok) return check.url.href;
  }
  return null;
}

/** True when `text` has a link to this Instagram post, in either link form. */
export function textHasPostLink(text: string, post: InstagramPostLink): boolean {
  for (const match of text.matchAll(LINKS_IN_TEXT)) {
    const raw = match[0].replace(/[.,;:!?)\]}>]+$/, '');
    const link = parseInstagramPostUrl(/^https?:/i.test(raw) ? raw : `https://${raw}`);
    if (link !== null && link.code === post.code) return true;
  }
  return false;
}

function parseJsonObject(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new RequestError('bad_request');
  }
}

/** Map a database error to a response, logging only the function and code. */
function rpcFailure(fn: RecipesFunction, code: string | null, deps: RecipesDeps): never {
  if (code === SQLSTATE.deviceNotRecognised) throw new RequestError('unauthorized');
  if (code === SQLSTATE.roleNotAllowed) throw new RequestError('forbidden');
  if (code === SQLSTATE.rateLimited) throw new RequestError('rate_limited');
  deps.logError('recipes rpc failed', { fn, code });
  throw new RequestError('server_error');
}

async function call(
  fn: RecipesFunction,
  args: Record<string, unknown>,
  deps: RecipesDeps,
): Promise<unknown> {
  const result = await deps.rpc(fn, args);
  if (!result.ok) rpcFailure(fn, result.code, deps);
  return result.data;
}

interface SavedRecipe {
  id: string;
  title: string;
  already: boolean;
}

/** A recipe already saved with the shared link, and whether a person has edited it. */
interface ExistingRecipe {
  id: string;
  title: string;
  edited: boolean;
}

function isExistingRecipe(data: unknown): data is ExistingRecipe {
  if (typeof data !== 'object' || data === null) return false;
  const { id, title, edited } = data as Record<string, unknown>;
  return typeof id === 'string' && typeof title === 'string' && typeof edited === 'boolean';
}

function isSavedRecipe(data: unknown): data is SavedRecipe {
  if (typeof data !== 'object' || data === null) return false;
  const { id, title, already } = data as Record<string, unknown>;
  return typeof id === 'string' && typeof title === 'string' && typeof already === 'boolean';
}

function isCatalog(data: unknown): data is CatalogEntry[] {
  return (
    Array.isArray(data) &&
    data.every(
      (entry: unknown) =>
        typeof entry === 'object' &&
        entry !== null &&
        typeof (entry as CatalogEntry).id === 'string' &&
        typeof (entry as CatalogEntry).name === 'string' &&
        Array.isArray((entry as CatalogEntry).aliases),
    )
  );
}

/** What reading the link gave: a recipe, or the reason there is none. */
type Reading =
  | {
      readonly kind: 'recipe';
      readonly draft: RecipeDraft;
      readonly partial: boolean;
      /**
       * What the recipe was read from, as text: the reader view of a page, or
       * the shared text. A function, so the work runs only after the recipe is
       * saved and a failure there cannot block the save.
       */
      readonly source: () => string;
    }
  | {
      readonly kind: 'none';
      readonly reason: RecipesFailReason;
      /** The caption of an Instagram post that was read and gave no recipe. */
      readonly caption?: string;
    };

function fetchReason(fetched: FetchResult & { ok: false }): RecipesFailReason {
  const { failure } = fetched;
  return failure.kind === 'http-error' ? `http-${failure.status}` : failure.kind;
}

function none(reason: RecipesFailReason): Reading & { kind: 'none' } {
  return { kind: 'none', reason };
}

/** Read a recipe from clipboard text, with the shared link as its source. */
function fromText(
  text: string,
  sourceUrl: string,
  sourceName: string | null,
  otherwise: RecipesFailReason,
): Reading {
  if (text === '') return none(otherwise);
  const reading = captionToRecipe(text);
  if (reading.kind !== 'recipe') {
    return none(reading.kind === 'failed' ? reading.reason : otherwise);
  }
  const { recipe } = reading;
  return {
    kind: 'recipe',
    partial: false,
    source: () => plainTextToMarkdown(text.slice(0, RECIPES_LIMITS.text)).markdown,
    draft: {
      title: recipe.title,
      sourceName,
      sourceUrl,
      servings: null,
      activeMinutes: null,
      ingredients: recipe.ingredients,
      steps: recipe.steps,
    },
  };
}

/** What the post page gave: a recipe, or why not, with the caption when there is one. */
async function readPost(link: InstagramPostLink, deps: RecipesDeps) {
  const fetched = await deps.fetchPage(link.url);
  if (!fetched.ok) return { reading: none(fetchReason(fetched)), author: null };
  const caption = captionFromInstagramHtml(fetched.html);
  if (caption === null) {
    const login = new URL(fetched.finalUrl).pathname.startsWith('/accounts/login');
    return { reading: none(login ? 'login-wall' : 'no-caption'), author: null };
  }
  const source = instagramSource(caption.author);
  const reading = fromText(caption.text, link.url, source, 'no-recipe');
  return {
    reading: reading.kind === 'recipe' ? reading : { ...reading, caption: caption.text },
    author: caption.author,
  };
}

/**
 * Why neither the caption nor the copied text gave a recipe. An offer by
 * message wins. Then the post's own caption, when it was read. Then the text.
 */
function postReason(post: Reading & { kind: 'none' }, text: RecipesFailReason): RecipesFailReason {
  if (post.reason === 'recipe-by-message' || text === 'recipe-by-message') {
    return 'recipe-by-message';
  }
  return post.caption === undefined ? text : post.reason;
}

/**
 * The text is read only when it belongs to this post: the Shortcut sent it
 * as the shared input, or it has the post's own link. Clipboard text with
 * no such link may be from anything, so it is never saved from.
 */
async function readInstagram(
  link: InstagramPostLink,
  request: RecipesRequest,
  deps: RecipesDeps,
): Promise<Reading> {
  const { reading: post, author } = await readPost(link, deps);
  if (post.kind === 'recipe') return post;
  const { text } = request;
  let reason = post.reason;
  // The post could not be read, or held no recipe: try the text, but only
  // when it belongs to this post.
  if (request.textSource === 'share' || textHasPostLink(text, link)) {
    const copied = fromText(text, link.url, instagramSource(author), post.reason);
    if (copied.kind === 'recipe') return copied;
    reason = postReason(post, copied.reason);
  }
  if (recipeMayBeInImages(reason, request.url)) reason = 'recipe-in-images';
  return { ...post, reason };
}

function instagramSource(author: string | null): string {
  return author === null ? 'Instagram' : `@${author} on Instagram`;
}

/** Read the page's own recipe data. Text is never used for a page that is not Instagram. */
async function readPage(url: string, deps: RecipesDeps): Promise<Reading> {
  const fetched = await deps.fetchPage(url);
  if (!fetched.ok) return { kind: 'none', reason: fetchReason(fetched) };
  const recipe = extractRecipeFromHtml(fetched.html, fetched.finalUrl);
  const { partial } = detectPartialRecipe(fetched.html, recipe);
  if (recipe === null) return { kind: 'none', reason: partial ? 'paywalled' : 'no-recipe' };
  return {
    kind: 'recipe',
    partial,
    source: () => readerView(fetched.html, fetched.finalUrl).markdown,
    draft: {
      title: recipe.title,
      sourceName: recipe.sourceName,
      sourceUrl: recipe.sourceUrl ?? fetched.finalUrl,
      servings: recipe.servings,
      activeMinutes: recipe.activeMinutes,
      ingredients: recipe.ingredients,
      steps: recipe.steps,
    },
  };
}

/** The link as kept on a To fix item: no credentials, no fragment. */
function storedAddress(url: string): string {
  const parsed = new URL(url);
  parsed.username = '';
  parsed.password = '';
  parsed.hash = '';
  return parsed.href.slice(0, RECIPES_LIMITS.url);
}

/** What one To fix item is about. */
interface Failure {
  readonly reason: RecipesFailReason;
  /** The Instagram post, when the link is one. */
  readonly post: InstagramPostLink | null;
  readonly caption?: string | undefined;
}

async function toFix(
  hash: string,
  request: RecipesRequest,
  { reason, post, caption }: Failure,
  deps: RecipesDeps,
): Promise<Response> {
  const args = {
    device_token_hash: hash,
    url: post?.url ?? storedAddress(request.url),
    reason,
    summary: failureItemSummary(reason, post !== null),
    shared_text: request.text === '' ? null : request.text.slice(0, RECIPES_LIMITS.storedText),
  };
  await recordFailure(args, caption === undefined ? '' : captionForDetail(caption), deps);
  return json(200, { ok: true, result: 'to_fix', summary: TO_FIX_SUMMARY });
}

/**
 * The function and its migration do not go live at the same moment. A
 * database that does not take a caption yet still gets the item, without it.
 */
async function recordFailure(
  args: Record<string, unknown>,
  caption: string,
  deps: RecipesDeps,
): Promise<void> {
  const fn = 'recipes_record_failure';
  if (caption !== '') {
    const result = await deps.rpc(fn, { ...args, caption });
    if (result.ok) return;
    if (result.code !== SQLSTATE.noSuchFunction) rpcFailure(fn, result.code, deps);
  }
  await call(fn, args, deps);
}

/**
 * Store the source data of a new recipe, with `recipes_save_source`. The
 * recipe is saved already, so a failure, even a thrown one, is logged by code
 * or error name and never changes the answer. Nothing is stored for text
 * that is empty.
 */
async function keepSource(
  hash: string,
  recipeId: string,
  address: string,
  makeContent: () => string,
  deps: RecipesDeps,
): Promise<void> {
  let content: string;
  try {
    content = makeContent();
  } catch (error) {
    deps.logError('recipes read source threw', {
      error: error instanceof Error ? error.name : 'unknown',
    });
    return;
  }
  if (content.trim() === '') return;
  let url: string | null = null;
  try {
    url = storedAddress(address);
  } catch {
    // No usable address: the source is kept without one.
  }
  try {
    const stored = await deps.rpc('recipes_save_source', {
      device_token_hash: hash,
      recipe_id: recipeId,
      source_url: url,
      content: content.slice(0, RECIPES_LIMITS.source),
    });
    if (!stored.ok) deps.logError('recipes save source failed', { code: stored.code });
  } catch (error) {
    deps.logError('recipes save source threw', {
      error: error instanceof Error ? error.name : 'unknown',
    });
  }
}

function savedResponse(saved: SavedRecipe): Response {
  return json(200, {
    ok: true,
    result: saved.already ? 'already_saved' : 'saved',
    summary: saved.already ? alreadySavedSummary(saved.title) : savedSummary(saved.title),
    recipe_id: saved.id,
  });
}

function askedResponse(existing: ExistingRecipe): Response {
  return json(200, {
    ok: true,
    result: 'asked',
    summary: askedSummary(existing.title),
    recipe_id: existing.id,
  });
}

/**
 * The shared link is already saved. A recipe that nobody edited is replaced
 * with a fresh read of the page. An edited one is kept, and a To fix item
 * asks whether to replace it. A page that cannot be read now, or shows only
 * a preview, changes nothing: the answer is "already saved". So does an
 * Instagram post, whether edited or not.
 */
async function shareOfSaved(
  hash: string,
  request: RecipesRequest,
  link: InstagramPostLink | null,
  variants: readonly string[],
  existing: ExistingRecipe,
  deps: RecipesDeps,
): Promise<Response> {
  const already = (title: string) => savedResponse({ ...existing, title, already: true });
  // An Instagram post is never replaced from a share. Its caption may come
  // from text the device sent, which is not the post, so the recipe stays.
  if (link !== null) return already(existing.title);
  if (existing.edited) {
    const asked = await call(
      'recipes_ask_replace',
      {
        device_token_hash: hash,
        recipe_id: existing.id,
        source_urls: variants,
        page_hash: await pageHashOrNull(request.url, deps),
      },
      deps,
    );
    // Kept before, and the page is the same: nothing was filed, so say "already saved".
    if ((asked as { reason?: unknown } | null)?.reason === 'kept') return already(existing.title);
    return askedResponse(existing);
  }

  const reading = await readPage(request.url, deps);
  if (reading.kind === 'none' || reading.partial) return already(existing.title);
  const checked = checkDraft(reading.draft);
  if (!checked.ok) return already(existing.title);
  const catalog = await call('recipes_catalog', { device_token_hash: hash }, deps);
  if (!isCatalog(catalog)) {
    deps.logError('recipes catalog returned an unexpected shape', {});
    throw new RequestError('server_error');
  }
  const rows = ingredientRows(checked.ingredientsText, buildCatalogIndex(catalog));
  if (rows.length > DRAFT_LIMITS.ingredientLines) return already(existing.title);

  const address = reading.draft.sourceUrl ?? request.url;
  const replaced = await deps.rpc('recipes_replace_recipe', {
    device_token_hash: hash,
    recipe_id: existing.id,
    source_urls: variants,
    recipe: checked.recipe,
    ingredients: rows,
    source_url: sourceAddress(address),
    source_content: sourceContent(reading.source, deps),
  });
  if (!replaced.ok && replaced.code === SQLSTATE.outsideLimits) return already(existing.title);
  if (!replaced.ok) rpcFailure('recipes_replace_recipe', replaced.code, deps);
  const outcome = replaced.data as { title?: unknown; result?: unknown } | null;
  const title = typeof outcome?.title === 'string' ? outcome.title : existing.title;
  if (outcome?.result === 'asked') return askedResponse({ ...existing, title });
  if (outcome?.result === 'replaced') {
    return json(200, {
      ok: true,
      result: 'replaced',
      summary: replacedSummary(title),
      recipe_id: existing.id,
    });
  }
  if (outcome?.result !== 'unchanged') {
    deps.logError('recipes replace returned an unexpected shape', {});
    throw new RequestError('server_error');
  }
  return already(title);
}

/**
 * A fingerprint of the page's recipe, for the "Imported again" item: after
 * Keep mine, the database asks again only when this changes. Null when the
 * page cannot be read, shows only a preview, or fails the limits: the item
 * is then filed as before, with no fingerprint. Best effort: it never fails
 * the share.
 */
async function pageHashOrNull(url: string, deps: RecipesDeps): Promise<string | null> {
  try {
    const reading = await readPage(url, deps);
    if (reading.kind === 'none' || reading.partial) return null;
    const checked = checkDraft(reading.draft);
    return checked.ok ? await recipeReadingHash(checked.recipe, checked.ingredientsText) : null;
  } catch (error) {
    deps.logError('recipes page hash threw', {
      error: error instanceof Error ? error.name : 'unknown',
    });
    return null;
  }
}

/** The page's source data for a replace, or null when it cannot be read or is empty. */
function sourceContent(makeContent: () => string, deps: RecipesDeps): string | null {
  try {
    const content = makeContent().slice(0, RECIPES_LIMITS.source);
    return content.trim() === '' ? null : content;
  } catch (error) {
    deps.logError('recipes read source threw', {
      error: error instanceof Error ? error.name : 'unknown',
    });
    return null;
  }
}

/** The address as stored with a source, or null when it cannot be cleaned. */
function sourceAddress(address: string): string | null {
  try {
    return storedAddress(address);
  } catch {
    return null;
  }
}

/**
 * The post behind an Instagram `/share/...` link, found by the guarded fetch,
 * which follows its redirect. No post when the link is of another kind, or
 * does not lead to one. `loginWall` when it ends on a sign-in page that names
 * no post.
 */
async function followShareLink(
  url: string,
  deps: RecipesDeps,
): Promise<{ link: InstagramPostLink | null; url: string; loginWall?: boolean }> {
  if (!isInstagramShareLink(url)) return { link: null, url };
  const fetched = await deps.fetchPage(url);
  if (!fetched.ok) return { link: null, url };
  const landing = shareLanding(fetched.finalUrl);
  if (landing.kind === 'post') return { link: landing.post, url: landing.url };
  return { link: null, url, loginWall: landing.kind === 'login-wall' };
}

async function saveShared(
  hash: string,
  request: RecipesRequest,
  deps: RecipesDeps,
): Promise<Response> {
  const shared = instagramPostOf(request.url);
  const variants =
    shared === null ? sourceUrlVariants([request.url]) : instagramPostUrlVariants(shared);

  // Token, role, and rate limit, before any page is fetched.
  const begun = await call(
    'recipes_begin',
    { device_token_hash: hash, source_urls: variants },
    deps,
  );
  const existing = (begun as { existing?: unknown } | null)?.existing ?? null;
  if (existing !== null) {
    if (!isExistingRecipe(existing)) {
      deps.logError('recipes begin returned an unexpected shape', {});
      throw new RequestError('server_error');
    }
    return shareOfSaved(hash, request, shared, variants, existing, deps);
  }

  const followed =
    shared === null ? await followShareLink(request.url, deps) : { link: shared, url: request.url };
  const { link, url } = followed;
  if ('loginWall' in followed && followed.loginWall) {
    return toFix(hash, request, { reason: 'login-wall', post: null }, deps);
  }
  const reading =
    link === null
      ? await readPage(request.url, deps)
      : await readInstagram(link, { ...request, url }, deps);
  if (reading.kind === 'none') {
    return toFix(hash, request, { ...reading, post: link }, deps);
  }
  const invalid: Failure = { reason: 'invalid-recipe', post: link };

  const checked = checkDraft(reading.draft);
  if (!checked.ok) return toFix(hash, request, invalid, deps);

  const catalog = await call('recipes_catalog', { device_token_hash: hash }, deps);
  if (!isCatalog(catalog)) {
    deps.logError('recipes catalog returned an unexpected shape', {});
    throw new RequestError('server_error');
  }
  const rows = ingredientRows(checked.ingredientsText, buildCatalogIndex(catalog));
  if (rows.length > DRAFT_LIMITS.ingredientLines) {
    return toFix(hash, request, invalid, deps);
  }
  const result = await deps.rpc('recipes_save_recipe', {
    device_token_hash: hash,
    recipe: checked.recipe,
    ingredients: rows,
    partial: reading.partial,
  });
  // The database refused the recipe as outside its limits. Keep the link.
  if (!result.ok && result.code === SQLSTATE.outsideLimits) {
    return toFix(hash, request, invalid, deps);
  }
  if (!result.ok) rpcFailure('recipes_save_recipe', result.code, deps);
  const saved = result.data;
  if (!isSavedRecipe(saved)) {
    deps.logError('recipes save returned an unexpected shape', {});
    throw new RequestError('server_error');
  }
  // Log the new recipe as an import run. Best effort: the recipe is saved, so
  // a failure here, even a thrown one, is logged by code or error name and
  // never changes the answer.
  if (!saved.already) {
    try {
      const logged = await deps.rpc('recipes_record_import', {
        device_token_hash: hash,
        recipe_id: saved.id,
      });
      if (!logged.ok) deps.logError('recipes record import failed', { code: logged.code });
    } catch (error) {
      deps.logError('recipes record import threw', {
        error: error instanceof Error ? error.name : 'unknown',
      });
    }
    // Keep what the recipe was read from. Best effort in the same way.
    await keepSource(
      hash,
      saved.id,
      link?.url ?? reading.draft.sourceUrl ?? request.url,
      reading.source,
      deps,
    );
  }
  return savedResponse(saved);
}

const ROUTE = /\/v1\/recipes\/?$/;

/** Build the request handler. */
export function createRecipesHandler(deps: RecipesDeps): (request: Request) => Promise<Response> {
  return async (request) => {
    try {
      if (!ROUTE.test(new URL(request.url).pathname)) return fail('not_found');
      if (request.method !== 'POST') return fail('method_not_allowed');

      // The token's shape is checked before the body is read. The database
      // checks the hash. Every token failure looks the same.
      const token = bearerToken(request.headers.get('authorization'));
      if (token === null) return fail('unauthorized');

      const parsed = parseRecipesRequest(parseJsonObject(await readBody(request)));
      if (parsed === null) return fail('bad_request');
      return await saveShared(await hashDeviceToken(token), parsed, deps);
    } catch (error) {
      if (error instanceof RequestError) return fail(error.code);
      deps.logError('recipes failed', { error: error instanceof Error ? error.name : 'unknown' });
      return fail('server_error');
    }
  };
}
