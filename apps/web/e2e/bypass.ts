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
    sameOrigin = new URL(requestUrl).origin === new URL(baseURL).origin;
  } catch {
    return {};
  }
  if (!sameOrigin) return {};
  return {
    'x-vercel-protection-bypass': secret,
    'x-vercel-set-bypass-cookie': 'true',
  };
}
