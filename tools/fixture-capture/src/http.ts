// Polite fetching: a descriptive user agent, no cookies, a timeout, a size cap,
// and at most three redirects that stay on the same site.

import { AGENT_TOKEN } from './robots';

export const USER_AGENT = `${AGENT_TOKEN}/1.0 (test-fixture research; reads one page per recipe; obeys robots.txt)`;
export const TIMEOUT_MS = 10_000;
export const MAX_BYTES = 2 * 1024 * 1024;
export const MAX_REDIRECTS = 3;

export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

export type FetchOutcome =
  | { kind: 'ok'; body: string; finalUrl: string }
  | { kind: 'failed'; status?: number }
  | { kind: 'too-large' }
  | { kind: 'disallowed' };

const siteOf = (host: string): string => host.toLowerCase().replace(/^www\./, '');

export const sameSite = (a: URL, b: URL): boolean => siteOf(a.hostname) === siteOf(b.hostname);

/** Read at most `max` bytes. Returns null when the body is larger. */
async function readCapped(response: Response, max: number): Promise<string | null> {
  const declared = Number(response.headers.get('content-length') ?? '0');
  if (declared > max) return null;
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export interface GetOptions {
  fetchFn: FetchFn;
  /** Called with each URL before it is requested. Return false to refuse it. */
  allow?: (url: URL) => boolean;
  maxBytes?: number;
}

/** GET one page. Never throws, and never reports why it failed. */
export async function getPage(start: URL, options: GetOptions): Promise<FetchOutcome> {
  const max = options.maxBytes ?? MAX_BYTES;
  let url = start;
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      if (options.allow && !options.allow(url)) return { kind: 'disallowed' };
      const response = await options.fetchFn(url.href, {
        redirect: 'manual',
        headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        credentials: 'omit',
      });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) return { kind: 'failed' };
        const next = new URL(location, url);
        if (!/^https?:$/.test(next.protocol) || !sameSite(start, next)) return { kind: 'failed' };
        url = next;
        continue;
      }
      if (!response.ok) return { kind: 'failed', status: response.status };
      const body = await readCapped(response, max);
      return body === null ? { kind: 'too-large' } : { kind: 'ok', body, finalUrl: url.href };
    }
    return { kind: 'failed' };
  } catch {
    return { kind: 'failed' };
  }
}
