// Turn an attention item's `detail` JSON into rows for a small definition
// list. Pure.
//
// The detail comes from other features, so its keys and values are not
// known. Every value becomes plain text, which React escapes. A value gets a
// link only when it is a web address that starts with http or https, so a
// `javascript:` or `data:` value can never become a link.

export interface DetailEntry {
  label: string;
  /** Plain text to show when collapsed. Cut at `VALUE_MAX` characters. */
  value: string;
  /** The whole text, never cut. */
  full: string;
  /** True when `value` is shorter than `full`. */
  cut: boolean;
  /** Set only for an http or https address. */
  href: string | null;
}

export const MAX_ENTRIES = 20;
export const VALUE_MAX = 500;
const LABEL_MAX = 40;

/** "original_text" and "originalText" both become "Original text". */
export function humanizeKey(key: string): string {
  const spaced = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_\-.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (spaced === '') return 'Detail';
  const cut = spaced.length > LABEL_MAX ? `${spaced.slice(0, LABEL_MAX - 1)}…` : spaced;
  return cut.charAt(0).toUpperCase() + cut.slice(1).toLowerCase();
}

/** The address when `value` is, in full, an http or https address. Otherwise null. */
export function webAddress(value: string): string | null {
  const text = value.trim();
  if (text === '' || /\s/.test(text)) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
}

/** The text cut to `VALUE_MAX` characters, ending in an ellipsis when cut. */
export function truncate(text: string): string {
  return text.length > VALUE_MAX ? `${text.slice(0, VALUE_MAX - 1)}…` : text;
}

function valueText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value.trim() === '' ? null : value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value) ?? null;
  } catch {
    return null;
  }
}

/**
 * Rows for the definition list, in key order. Empty values are skipped. At
 * most `MAX_ENTRIES` rows are returned. Anything that is not an object gives
 * no rows.
 */
export function detailEntries(detail: unknown): DetailEntry[] {
  if (typeof detail !== 'object' || detail === null || Array.isArray(detail)) return [];
  const entries: DetailEntry[] = [];
  for (const [key, raw] of Object.entries(detail)) {
    const text = valueText(raw);
    if (text === null) continue;
    const href = typeof raw === 'string' ? webAddress(raw) : null;
    const value = truncate(text);
    entries.push({ label: humanizeKey(key), value, full: text, cut: value !== text, href });
    if (entries.length === MAX_ENTRIES) break;
  }
  return entries;
}
