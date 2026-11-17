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
 * The Content-Security-Policy value. Next.js writes small inline scripts into
 * each page, so scripts need 'unsafe-inline' until a per-request nonce is
 * added. Everything else is locked to this site, the Supabase origin, and
 * https images.
 */
export function buildCsp({ supabaseUrl, dev = false }: HeaderOptions = {}): string {
  const scripts = ["'self'", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : [])];
  const directives: Array<[string, string[]]> = [
    ['default-src', ["'self'"]],
    ['script-src', scripts],
    ['style-src', ["'self'", "'unsafe-inline'"]],
    ['img-src', ["'self'", 'https:', 'data:']],
    ['font-src', ["'self'"]],
    ['connect-src', ["'self'", ...supabaseOrigins(supabaseUrl)]],
    ['manifest-src', ["'self'"]],
    ['object-src', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['form-action', ["'self'"]],
    ['frame-ancestors', ["'none'"]],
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
