/**
 * The link that runs the sync Shortcut on the phone (#22). The link does
 * nothing on a device without the Shortcuts app.
 */
export const SYNC_SHORTCUT_NAME = 'Beryl to Groceries';

/** The plain link. It leaves the person in Shortcuts when the run ends. */
export function shortcutRunUrl(name: string = SYNC_SHORTCUT_NAME): string {
  return `shortcuts://run-shortcut?name=${encodeURIComponent(name)}`;
}

/**
 * An x-callback-url link: iOS returns to `returnUrl` when the Shortcut
 * succeeds, is cancelled, or fails. `returnUrl` is absolute and comes from the
 * request, never from a fixed domain.
 */
export function shortcutCallbackUrl(returnUrl: string, name: string = SYNC_SHORTCUT_NAME): string {
  const back = encodeURIComponent(returnUrl);
  return (
    'shortcuts://x-callback-url/run-shortcut' +
    `?name=${encodeURIComponent(name)}` +
    `&x-success=${back}&x-cancel=${back}&x-error=${back}`
  );
}

/**
 * The absolute URL of a path on this app, from the request headers. Behind
 * Vercel the proxy sets `x-forwarded-host` and `x-forwarded-proto`. Returns
 * null when there is no host, so the caller can fall back to the plain link.
 */
export function requestOrigin(headers: { get(name: string): string | null }): string | null {
  const host = (headers.get('x-forwarded-host') ?? headers.get('host'))?.split(',')[0]?.trim();
  if (!host || !/^[A-Za-z0-9.-]+(:\d{1,5})?$/.test(host)) return null;
  const forwarded = headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const local = /^(localhost|127\.0\.0\.1)(:|$)/.test(host);
  const proto =
    forwarded === 'http' || forwarded === 'https' ? forwarded : local ? 'http' : 'https';
  return `${proto}://${host}`;
}
