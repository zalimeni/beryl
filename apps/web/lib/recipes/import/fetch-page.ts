// Fetch one recipe page for the import, with guards against server-side
// request forgery (SSRF) and against pages that are slow or huge.
//
// This file must only run on the server. It has no `server-only` import so
// that tests can load it, but it uses `node:dns`, which a browser bundle
// cannot include. Only the import server action calls it.
//
// What the guards do:
//   - Only https. An http address is upgraded to https first.
//   - No credentials in the address, no port other than 443, no IP literals,
//     and no names such as localhost, *.local, *.internal, *.localhost.
//   - The name is resolved here, and every address must be public. One bad
//     address in the answer refuses the whole name.
//   - Redirects are never followed by fetch. We follow at most 3, and each
//     hop gets the same checks.
//   - One 8 second limit covers every hop, the name lookups, and reading the
//     body. The body is read up to 2 MB and not past it.
//   - Only text/html and application/xhtml+xml are read.
//   - The request sends no cookies and no credentials, and a plain user agent.
//
// RESIDUAL RISK, accepted: DNS rebinding. We check the addresses a name
// resolves to, then fetch() resolves the name again to connect. A hostile DNS
// server could answer with a public address the first time and a private one
// the second. Closing that gap needs a connection that is pinned to the
// checked address, which needs an HTTP client library (undici) that this app
// does not depend on. We accept the risk because only signed-in admin and
// editor members can reach this code, and they are trusted household members.
// Revisit it if the import is ever opened to other users.

import { lookup } from 'node:dns/promises';
import { validateImportUrl, isBlockedAddress, type UrlRejection } from './url-guard';

export const FETCH_LIMITS = {
  /** One limit for the whole import, in milliseconds. */
  timeoutMs: 8000,
  /** The most bytes of page we read. */
  maxBytes: 2 * 1024 * 1024,
  /** The most redirects we follow. */
  maxRedirects: 3,
} as const;

export const USER_AGENT = 'BerylRecipeImport/1.0 (reads schema.org recipe data from a page)';

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const HTML_TYPES = new Set(['text/html', 'application/xhtml+xml']);

export type FetchFailure =
  /** The address is not a web address we accept. `detail` says which rule. */
  | {
      readonly kind: 'invalid-url';
      readonly detail: Exclude<UrlRejection, 'ip-literal' | 'blocked-host'>;
    }
  /** The address, its resolved IP, or a redirect target is not allowed. */
  | { readonly kind: 'blocked' }
  | { readonly kind: 'timeout' }
  | { readonly kind: 'too-large' }
  | { readonly kind: 'not-html' }
  | { readonly kind: 'http-error'; readonly status: number }
  | { readonly kind: 'too-many-redirects' }
  /** The name did not resolve, or the connection failed. */
  | { readonly kind: 'unreachable' };

export type FetchResult =
  | { readonly ok: true; readonly html: string; readonly finalUrl: string }
  | { readonly ok: false; readonly failure: FetchFailure };

/** Everything that touches the network, so tests can replace it. */
export interface FetchDeps {
  fetch: typeof fetch;
  /** Every address a name resolves to. */
  resolve: (hostname: string) => Promise<string[]>;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
}

export const defaultDeps: FetchDeps = {
  fetch: (input, init) => fetch(input, init),
  resolve: async (hostname) => {
    const answers = await lookup(hostname, { all: true, verbatim: true });
    return answers.map((answer) => answer.address);
  },
};

class Stop extends Error {
  constructor(readonly failure: FetchFailure) {
    super(failure.kind);
  }
}

const fail = (failure: FetchFailure): FetchResult => ({ ok: false, failure });

/** Reject when the signal aborts, so a stuck lookup or read cannot outlive the limit. */
function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new Stop({ kind: 'timeout' }));
    if (signal.aborted) return onAbort();
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

/** Check an address and its resolved IPs. Returns the URL to fetch. */
async function checkTarget(
  raw: string,
  base: string | undefined,
  deps: FetchDeps,
  signal: AbortSignal,
): Promise<URL> {
  const check = validateImportUrl(raw, base);
  if (!check.ok) {
    if (check.reason === 'ip-literal' || check.reason === 'blocked-host') {
      throw new Stop({ kind: 'blocked' });
    }
    throw new Stop({ kind: 'invalid-url', detail: check.reason });
  }

  let addresses: string[];
  try {
    addresses = await abortable(deps.resolve(check.url.hostname), signal);
  } catch (error) {
    if (error instanceof Stop) throw error;
    throw new Stop({ kind: 'unreachable' });
  }
  if (addresses.length === 0) throw new Stop({ kind: 'unreachable' });
  if (addresses.some(isBlockedAddress)) throw new Stop({ kind: 'blocked' });
  return check.url;
}

function discard(response: Response): void {
  response.body?.cancel().catch(() => undefined);
}

function mediaType(response: Response): string {
  return (response.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
}

function charsetOf(response: Response): string {
  const match = /charset\s*=\s*"?([\w.:-]+)"?/i.exec(response.headers.get('content-type') ?? '');
  return match?.[1] ?? 'utf-8';
}

function decode(bytes: Uint8Array, charset: string): string {
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

/** Read the body, and stop as soon as it passes the size limit. */
async function readBody(
  response: Response,
  maxBytes: number,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    discard(response);
    throw new Stop({ kind: 'too-large' });
  }
  if (response.body === null) return new Uint8Array();

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await abortable(reader.read(), signal);
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) throw new Stop({ kind: 'too-large' });
      chunks.push(value);
    }
  } catch (error) {
    reader.cancel().catch(() => undefined);
    throw error;
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/**
 * Fetch a recipe page. Returns the page text and the address it came from
 * after redirects, or the reason it failed. It never throws. The page text
 * stays on the server: callers extract the fields and drop it.
 */
export async function fetchRecipePage(
  rawUrl: string,
  deps: FetchDeps = defaultDeps,
): Promise<FetchResult> {
  const maxBytes = deps.maxBytes ?? FETCH_LIMITS.maxBytes;
  const maxRedirects = deps.maxRedirects ?? FETCH_LIMITS.maxRedirects;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? FETCH_LIMITS.timeoutMs);
  const { signal } = controller;

  try {
    let target = await checkTarget(rawUrl, undefined, deps, signal);
    for (let hop = 0; ; hop += 1) {
      const response = await abortable(
        deps.fetch(target.href, {
          method: 'GET',
          // We follow redirects ourselves, so every hop is checked.
          redirect: 'manual',
          // No cookies and no credentials.
          credentials: 'omit',
          cache: 'no-store',
          referrerPolicy: 'no-referrer',
          headers: {
            'user-agent': USER_AGENT,
            accept: 'text/html,application/xhtml+xml;q=0.9',
          },
          signal,
        }),
        signal,
      );

      if (REDIRECT_STATUSES.has(response.status)) {
        const location = response.headers.get('location');
        discard(response);
        if (hop >= maxRedirects) return fail({ kind: 'too-many-redirects' });
        if (location === null || location.trim() === '') {
          return fail({ kind: 'http-error', status: response.status });
        }
        target = await checkTarget(location, target.href, deps, signal);
        continue;
      }

      if (response.status < 200 || response.status > 299) {
        discard(response);
        return fail({ kind: 'http-error', status: response.status });
      }
      if (!HTML_TYPES.has(mediaType(response))) {
        discard(response);
        return fail({ kind: 'not-html' });
      }

      const bytes = await readBody(response, maxBytes, signal);
      return { ok: true, html: decode(bytes, charsetOf(response)), finalUrl: target.href };
    }
  } catch (error) {
    if (error instanceof Stop) return fail(error.failure);
    return fail(signal.aborted ? { kind: 'timeout' } : { kind: 'unreachable' });
  } finally {
    clearTimeout(timer);
  }
}
