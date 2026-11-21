// GENERATED from packages/core/src/recipe-import/url-guard.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// Rules for which web addresses the import may fetch. Pure, so it is unit
// tested without a network, and it runs the same in Node and in Deno.
//
// Ported from apps/web/lib/recipes/import/url-guard.ts for the capture
// Edge Function, with one change: IP literals are recognised by the pure
// `ipVersion` below instead of `node:net`. The web copy's tests run here
// too, unchanged, so the two agree.
//
// The import fetches a page for a person on the server. That is a
// server-side request forgery risk: an address could point at this host, at
// a private network, or at a cloud metadata service. These rules refuse
// those. See fetch-page.ts for how they are used, and docs/recipes.md for
// the risk that remains.

export const MAX_URL_LENGTH = 2000;

// How much of a typed address is read before line breaks are joined.
const TYPED_URL_SCAN_LIMIT = (MAX_URL_LENGTH + 1) * 4;

/**
 * The address as typed in the form, ready to show again and to check. Line
 * breaks become spaces and the ends are trimmed. One character past the limit
 * is kept, so an address that is too long fails the check instead of being cut
 * to a different address. A missing or non-text value is "".
 */
export function readTypedUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  // Too long to join safely. Do not cut it down to a shorter address that
  // might pass. Return MAX_URL_LENGTH + 1 characters with white space made
  // visible as `_`, so nothing trims away and the length check refuses it.
  if (trimmed.length > TYPED_URL_SCAN_LIMIT) {
    return trimmed.slice(0, MAX_URL_LENGTH + 1).replace(/\s/g, '_');
  }
  const capped = trimmed;
  // Each run of white space that holds a line break becomes one space. `\s+`
  // matches a run once, so the work is linear; the old `\s*[\r\n]+\s*` was
  // quadratic on a long run of spaces.
  return capped
    .replace(/\s+/g, (run) => (/[\r\n]/.test(run) ? ' ' : run))
    .trim()
    .slice(0, MAX_URL_LENGTH + 1);
}

export type UrlRejection =
  'invalid-url' | 'bad-scheme' | 'credentials' | 'bad-port' | 'ip-literal' | 'blocked-host';

export type UrlCheck =
  { readonly ok: true; readonly url: URL } | { readonly ok: false; readonly reason: UrlRejection };

const BLOCKED_SUFFIXES = [
  '.local',
  '.internal',
  '.localhost',
  '.localdomain',
  '.home.arpa',
  '.lan',
] as const;

/**
 * True for names that must not be fetched: localhost, names ending in
 * `.local`, `.internal`, `.localhost` and a few more private suffixes, and
 * names with no dot at all (they resolve through local search domains).
 */
export function isBlockedHostname(hostname: string): boolean {
  const name = hostname.toLowerCase().replace(/\.+$/, '');
  if (name === '' || name === 'localhost' || !name.includes('.')) return true;
  return BLOCKED_SUFFIXES.some((suffix) => name.endsWith(suffix));
}

/**
 * Check an address someone typed, or a redirect target, and return the URL
 * to fetch. Only `https:` is allowed. `http:` is upgraded to `https:` first.
 * The address must have no credentials, no port other than the default, and
 * a name, not an IP address. IPv4 forms such as `2130706433` or `0x7f.1` are
 * turned into dotted form by the URL parser, so they are caught as IP
 * addresses too.
 */
export function validateImportUrl(raw: string, base?: string): UrlCheck {
  const text = raw.trim();
  if (text === '' || text.length > MAX_URL_LENGTH) return { ok: false, reason: 'invalid-url' };

  let url: URL;
  try {
    url = base === undefined ? new URL(text) : new URL(text, base);
  } catch {
    return { ok: false, reason: 'invalid-url' };
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { ok: false, reason: 'bad-scheme' };
  }
  if (url.username !== '' || url.password !== '') return { ok: false, reason: 'credentials' };
  // The URL parser drops a port that is the default for the scheme, so any
  // port left here is not the default.
  if (url.port !== '') return { ok: false, reason: 'bad-port' };

  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (ipVersion(host) !== 0) return { ok: false, reason: 'ip-literal' };
  if (isBlockedHostname(host)) return { ok: false, reason: 'blocked-host' };

  if (url.protocol === 'http:') url.protocol = 'https:';
  url.hash = '';
  return { ok: true, url };
}

// --- Addresses -------------------------------------------------------------

// Strict dotted decimal: four parts, each 0 to 255, no leading zeros.
const IPV4_PART = '(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
const IPV4 = new RegExp(`^${IPV4_PART}(?:\\.${IPV4_PART}){3}$`);
const HEX_GROUP = /^[0-9a-f]{1,4}$/i;

/** 4 for dotted IPv4, 6 for IPv6 text (no zone id), 0 for anything else. */
export function ipVersion(text: string): 0 | 4 | 6 {
  if (IPV4.test(text)) return 4;
  return ipv6Groups(text) === null ? 0 : 6;
}

/** Parse dotted IPv4 into four numbers, or null. */
export function parseIPv4(text: string): [number, number, number, number] | null {
  if (!IPV4.test(text)) return null;
  const parts = text.split('.').map(Number);
  const [a, b, c, d] = parts;
  if (
    parts.length !== 4 ||
    a === undefined ||
    b === undefined ||
    c === undefined ||
    d === undefined
  ) {
    return null;
  }
  return [a, b, c, d];
}

/** Parse IPv6 into eight 16-bit groups, or null. A zone id (`%eth0`) is refused. */
export function parseIPv6(text: string): number[] | null {
  return ipv6Groups(text);
}

/** The eight groups of IPv6 text, or null when the text is not IPv6. */
function ipv6Groups(text: string): number[] | null {
  if (text.includes('%') || !text.includes(':') || text.length > 45) return null;
  let work = text;
  // An embedded IPv4 tail, as in ::ffff:192.0.2.1, is two groups.
  const lastColon = work.lastIndexOf(':');
  const tail = work.slice(lastColon + 1);
  if (tail.includes('.')) {
    const v4 = parseIPv4(tail);
    if (v4 === null) return null;
    const high = ((v4[0] << 8) | v4[1]).toString(16);
    const low = ((v4[2] << 8) | v4[3]).toString(16);
    work = `${work.slice(0, lastColon + 1)}${high}:${low}`;
  }
  const halves = work.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] === '' ? [] : (halves[0] ?? '').split(':');
  const rest = halves.length === 2 ? (halves[1] === '' ? [] : (halves[1] ?? '').split(':')) : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...rest];
  if (groups.length !== 8) return null;
  const numbers = groups.map((group) => (HEX_GROUP.test(group) ? parseInt(group, 16) : NaN));
  return numbers.some(Number.isNaN) ? null : numbers;
}

/** Hosts that serve cloud metadata on an address that looks public. */
const METADATA_IPV4 = new Set([
  '168.63.129.16',
  '169.254.169.254',
  '169.254.170.2',
  '100.100.100.200',
]);

/**
 * True for IPv4 addresses that are not ordinary public hosts: unspecified
 * and "this network" (0/8), private (10/8, 172.16/12, 192.168/16), carrier
 * grade NAT (100.64/10), loopback (127/8), link-local and metadata
 * (169.254/16), protocol assignments (192.0.0/24), documentation ranges,
 * benchmarking (198.18/15), multicast (224/4), and reserved space (240/4,
 * which includes broadcast).
 */
export function isBlockedIPv4(parts: readonly [number, number, number, number]): boolean {
  const [a, b, c] = parts;
  if (METADATA_IPV4.has(parts.join('.'))) return true;
  return (
    a === 0 ||
    a === 10 ||
    (a === 100 && b >= 64 && b <= 127) ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

function v4From(high: number, low: number): [number, number, number, number] {
  return [high >> 8, high & 0xff, low >> 8, low & 0xff];
}

/**
 * True for IPv6 addresses that are not ordinary public hosts. Addresses that
 * carry an IPv4 address (mapped `::ffff:a.b.c.d`, translated, compatible
 * `::a.b.c.d`, NAT64 `64:ff9b::/96`, and 6to4 `2002::/16`) are judged by the
 * IPv4 address they carry. Everything outside global unicast (`2000::/3`) is
 * blocked, which covers unspecified, loopback, link-local, unique local,
 * multicast, and site-local. Teredo, documentation, and local-use NAT64
 * ranges are blocked too.
 */
export function isBlockedIPv6(groups: readonly number[]): boolean {
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = groups;
  const firstFiveZero = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0;

  // ::ffff:a.b.c.d (mapped) and ::ffff:0:a.b.c.d (translated).
  if (firstFiveZero && g5 === 0xffff) return isBlockedIPv4(v4From(g6, g7));
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0xffff && g5 === 0) {
    return isBlockedIPv4(v4From(g6, g7));
  }
  // ::a.b.c.d (compatible), :: and ::1 included.
  if (firstFiveZero && g5 === 0) return true;
  // 64:ff9b::/96 maps IPv4 into IPv6. 64:ff9b:1::/48 is local use.
  if (g0 === 0x64 && g1 === 0xff9b) {
    return g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 ? isBlockedIPv4(v4From(g6, g7)) : true;
  }
  // 2002::/16 (6to4) carries an IPv4 address in the next 32 bits.
  if (g0 === 0x2002) return isBlockedIPv4(v4From(g1, g2));

  // Only global unicast, 2000::/3, is allowed.
  if ((g0 & 0xe000) !== 0x2000) return true;
  if (g0 === 0x2001 && g1 === 0) return true; // Teredo, and other 2001::/32 uses
  if (g0 === 0x2001 && g1 === 0xdb8) return true; // documentation
  if (g0 === 0x3fff && g1 < 0x1000) return true; // documentation, 3fff::/20
  return false;
}

/**
 * True when a resolved address must not be fetched. Anything that does not
 * parse as an IP address counts as blocked, so a bad answer fails closed.
 */
export function isBlockedAddress(address: string): boolean {
  const text = address.trim().replace(/^\[|\]$/g, '');
  const v4 = parseIPv4(text);
  if (v4 !== null) return isBlockedIPv4(v4);
  const v6 = parseIPv6(text);
  if (v6 !== null) return isBlockedIPv6(v6);
  return true;
}
