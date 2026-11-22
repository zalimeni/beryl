/**
 * The link that runs the sync Shortcut on the phone (#22). The Shortcut is
 * built in #19, which fixes its name; change the name here when it does.
 * The link does nothing on a device without the Shortcuts app.
 */
export const SYNC_SHORTCUT_NAME = 'Beryl sync';

export function shortcutRunUrl(name: string = SYNC_SHORTCUT_NAME): string {
  return `shortcuts://run-shortcut?name=${encodeURIComponent(name)}`;
}
