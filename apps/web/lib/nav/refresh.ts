// When the installed app should reload its data after the person comes back
// to it. Pure, so the rules are unit tested without a browser.
//
// A recipe can be added in Safari (through a share-sheet Shortcut) while the
// Home Screen app waits in the background. When the person returns, the app
// asks the server for fresh data once. There is no polling and no realtime
// subscription.

/** The least time between two refreshes. */
export const REFRESH_MIN_INTERVAL_MS = 30_000;

/**
 * Pages that hold a form the person may be typing in. A refresh there could
 * disturb unsaved input, so it is skipped. These are the recipe editor, the
 * import page (a link field and a review editor), the To fix tab (its fix forms), and every settings form.
 * The Settings list itself has no form, so it refreshes.
 */
const FORM_ROUTES: readonly RegExp[] = [
  /^\/recipes\/new$/,
  /^\/recipes\/[^/]+\/edit$/,
  /^\/import$/,
  /^\/recipes\/to-fix$/,
  /^\/settings\/[^/]+$/,
];

/** True when `pathname` renders an editor or settings form. */
export function isFormRoute(pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return FORM_ROUTES.some((route) => route.test(path));
}

export interface RefreshCheck {
  /** The path now showing. */
  pathname: string;
  /** The time now, in milliseconds. */
  now: number;
  /** When the app last refreshed or last loaded, or null if it never has. */
  lastRefreshAt: number | null;
  /** Override for tests. */
  minIntervalMs?: number;
}

/**
 * Whether to refresh now: never on a form page, and at most once in the
 * minimum interval. A clock that went backwards counts as too soon.
 */
export function shouldRefresh({
  pathname,
  now,
  lastRefreshAt,
  minIntervalMs = REFRESH_MIN_INTERVAL_MS,
}: RefreshCheck): boolean {
  if (isFormRoute(pathname)) return false;
  if (lastRefreshAt === null) return true;
  const elapsed = now - lastRefreshAt;
  return elapsed >= minIntervalMs;
}
