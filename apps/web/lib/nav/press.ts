// Whether a press on a tab starts a navigation the bar should wait for. Pure.

export interface PressEvent {
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/**
 * True when pressing the link to `href` from `pathname` moves this window to
 * another path. A press with a modifier key opens a new tab or window, and a
 * press on the page already shown changes nothing, so neither has a new page
 * to wait for. Only the main button counts.
 */
export function startsNavigation(event: PressEvent, href: string, pathname: string): boolean {
  if (event.button !== 0) return false;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
  return href !== pathname;
}
