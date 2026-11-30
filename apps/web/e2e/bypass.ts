/**
 * Vercel "Protection Bypass for Automation" headers, for one origin only.
 * Playwright's extraHTTPHeaders go to every origin the page requests,
 * Supabase picture URLs included, so the tests add these by hand (#480).
 */
export function bypassHeadersFor(
  requestUrl: string,
  baseURL: string,
  secret: string | undefined,
): Record<string, string> {
  if (!secret) return {};
  let sameOrigin: boolean;
  try {
    const base = new URL(baseURL);
    // Only http(s) bases have a real origin. Others (data:, blob:, about:)
    // all have the opaque origin "null", which must never match.
    if (base.protocol !== 'https:' && base.protocol !== 'http:') return {};
    const target = new URL(requestUrl);
    // blob: URLs report the origin of the page that made them, so check
    // the scheme of the request itself too.
    if (target.protocol !== 'https:' && target.protocol !== 'http:') return {};
    sameOrigin = target.origin === base.origin;
  } catch {
    return {};
  }
  if (!sameOrigin) return {};
  return {
    'x-vercel-protection-bypass': secret,
    'x-vercel-set-bypass-cookie': 'true',
  };
}
