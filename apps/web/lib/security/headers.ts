import { CONSENT_FORM_ACTION_SOURCES } from '../auth/consent';

// CSP keywords are written with quotes around them: kw('self') is 'self'.
const kw = (name: string): string => `'${name}'`;

export type HeaderPair = { key: string; value: string };

export type HeaderOptions = {
  /** Value of NEXT_PUBLIC_SUPABASE_URL. Unset or invalid adds no extra origin. */
  supabaseUrl?: string | undefined;
  /** Development needs eval for React's debug tooling. Production does not. */
  dev?: boolean;
};

/**
 * The origins the browser may call besides this site: the Supabase origin
 * for https and for websockets. Read from the environment value, never
 * written down here. An empty list means the value was unset or not a URL.
 */
export function supabaseOrigins(supabaseUrl: string | undefined): string[] {
  if (!supabaseUrl) {
    return [];
  }
  let url: URL;
  try {
    url = new URL(supabaseUrl);
  } catch {
    return [];
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return [];
  }
  const socket = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return [url.origin, `${socket}//${url.host}`];
}

/**
 * The origin that serves recipe pictures, for img-src: the Supabase https
 * origin only, not the websocket one. Empty when the value is unset or not a
 * URL.
 */
export function supabaseImageOrigins(supabaseUrl: string | undefined): string[] {
  return supabaseOrigins(supabaseUrl).slice(0, 1);
}

/**
 * The Content-Security-Policy value. Next.js writes small inline scripts into
 * each page, so scripts need 'unsafe-inline' until a per-request nonce is
 * added. Everything else is locked to this site and the Supabase origin.
 */
export function buildCsp({ supabaseUrl, dev = false }: HeaderOptions = {}): string {
  const scripts = [kw('self'), kw('unsafe-inline'), ...(dev ? [kw('unsafe-eval')] : [])];
  const directives: Array<[string, string[]]> = [
    ['default-src', [kw('self')]],
    ['script-src', scripts],
    ['style-src', [kw('self'), kw('unsafe-inline')]],
    // Pictures come from this site, from data: addresses, and from the
    // Supabase origin, where signed recipe-picture addresses point. Not from
    // other sites: the browser never loads the address a recipe page gave.
    ['img-src', [kw('self'), 'data:', ...supabaseImageOrigins(supabaseUrl)]],
    ['font-src', [kw('self')]],
    ['connect-src', [kw('self'), ...supabaseOrigins(supabaseUrl)]],
    ['manifest-src', [kw('self')]],
    ['object-src', [kw('none')]],
    ['base-uri', [kw('self')]],
    // The OAuth consent form redirects to the connector's callback. Without
    // JavaScript that is a form post followed by a redirect, which
    // form-action also checks.
    ['form-action', [kw('self'), ...CONSENT_FORM_ACTION_SOURCES]],
    ['frame-ancestors', [kw('none')]],
  ];
  return directives.map(([name, values]) => `${name} ${values.join(' ')}`).join('; ');
}

/**
 * Headers for every route. The policy is report-only for now, so it logs
 * problems in the browser console and blocks nothing. Clickjacking is
 * enforced already by X-Frame-Options.
 */
export function buildSecurityHeaders(options: HeaderOptions = {}): HeaderPair[] {
  return [
    { key: 'Content-Security-Policy-Report-Only', value: buildCsp(options) },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
    { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  ];
}

/**
 * Headers for the public share page (`/s/<token>`, #282). They come after the
 * headers for every route, and a later rule wins for the same name. The link
 * is the only secret, so nothing may keep a copy of the page or tell another
 * site where it was: no referrer, no cache, no search index.
 */
export function buildShareHeaders(): HeaderPair[] {
  return [
    { key: 'Referrer-Policy', value: 'no-referrer' },
    { key: 'Cache-Control', value: 'private, no-store, max-age=0' },
    { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
  ];
}
