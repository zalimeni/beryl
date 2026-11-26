import { formatLineNotes, formatLineTitle } from './combine';

/** The push accepts at most this many ids, and so does the pull. */
export const SHARE_LINES_LIMIT = 100;

export interface ShareRecipe {
  id: string;
  title: string;
}

/**
 * One pending line. The caller passes the lines oldest first, ordered by
 * `created_at` then `id`, like `grocery_sync_pull_v2`.
 */
export interface ShareLine {
  id: string;
  title: string;
  amountText: string | null;
  recipes: readonly ShareRecipe[];
}

export interface SharePayload {
  /** The JSON text to hand to the Shortcut. */
  text: string;
  /** How many lines are in the text. */
  count: number;
  /** How many pending lines were left out by the limit. */
  rest: number;
}

const clean = (s: string): string => s.replace(/\s+/g, ' ').trim();

/**
 * Recipe titles in the order the pull gives them: by the cleaned title in
 * code point order (the SQL uses collation "C"), then by recipe id.
 */
function titlesInPullOrder(recipes: readonly ShareRecipe[]): string[] {
  return [...recipes]
    .map((r) => ({ id: r.id, title: r.title, key: clean(r.title) }))
    .sort((a, b) =>
      a.key < b.key ? -1 : a.key > b.key ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
    )
    .map((r) => r.title);
}

/**
 * The text for the "Beryl to Groceries" Shortcut (share sheet, Text input):
 * `{"ids":[...],"items":[{"title","notes"},...]}`.
 *
 * `title` and `notes` are exactly what `/v2/pull` gives for the same line.
 * The SQL builds them in `grocery_sync_pull_v2` (title: `title || ' · ' ||
 * amount_text` when the amount is not empty) and `grocery_format_notes`
 * (the same text as `formatLineNotes`). Lines keep the order given, so the
 * ids and the items line up. At most `SHARE_LINES_LIMIT` lines go in; `rest`
 * counts the others.
 */
export function buildSharePayload(lines: readonly ShareLine[]): SharePayload {
  const taken = lines.slice(0, SHARE_LINES_LIMIT);
  const text = JSON.stringify({
    ids: taken.map((l) => l.id),
    items: taken.map((l) => ({
      title: formatLineTitle(l.title, l.amountText),
      notes: formatLineNotes(titlesInPullOrder(l.recipes)),
    })),
  });
  return { text, count: taken.length, rest: lines.length - taken.length };
}
