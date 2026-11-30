// The client address for the share-link rate limit. Pure.
//
// The web server passes this to the database. It is a guard, not an access
// check: see docs/sharing.md for what it trusts.

const FALLBACK = 'unknown';

/** Read one header, from a Headers-like object. */
type HeaderReader = { get(name: string): string | null };

function firstAddress(value: string | null): string | null {
  if (value === null) return null;
  const first = value.split(',')[0]?.trim() ?? '';
  // An address is hex digits, dots, and colons. Anything else is not one.
  return /^[0-9a-f.:]{2,45}$/i.test(first) ? first.toLowerCase() : null;
}

/**
 * The address of the visitor. On Vercel, `x-vercel-forwarded-for` is set by
 * the platform, which replaces any value the client sent. The other two are
 * fallbacks for a local run. With none, every visitor shares one bucket.
 */
export function clientIp(headers: HeaderReader): string {
  return (
    firstAddress(headers.get('x-vercel-forwarded-for')) ??
    firstAddress(headers.get('x-real-ip')) ??
    firstAddress(headers.get('x-forwarded-for')) ??
    FALLBACK
  );
}
