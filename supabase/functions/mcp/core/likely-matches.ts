// GENERATED from packages/core/src/ingredients/likely-matches.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// Likely catalog matches for an ingredient line. Pure. The Fix line sheet
// shows them as pills, and the connector's `get_fix_queue` lists them as
// candidates, so both read from this one function.

import { singularize } from './singular.ts';

export interface PillEntry {
  name: string;
  aliases?: readonly string[];
}

/** The most pills of likely matches. */
export const MAX_PILLS = 6;

const STOP = new Set(['of', 'and', 'or', 'a', 'the', 'fresh', 'dried', 'for', 'to', 'in']);

function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word.length > 1 && !STOP.has(word))
    .map(singularize);
}

/**
 * Likely catalog matches for a line, best first, at most `limit`. A name
 * scores by the share of its words found in the line's text, and an exact
 * match of the wording scores highest. The current match is always first.
 * Words are compared in their singular form, so "tomatoes" finds "tomato".
 */
export function likelyMatches(
  text: string,
  wording: string | null,
  catalog: readonly PillEntry[],
  current: string | null,
  limit: number = MAX_PILLS,
): string[] {
  const textWords = new Set(words(text));
  const wordingKey = wording?.toLowerCase().trim() ?? '';
  const scored: { name: string; score: number }[] = [];
  for (const entry of catalog) {
    if (entry.name === current) continue;
    let score = 0;
    for (const label of [entry.name, ...(entry.aliases ?? [])]) {
      const own = words(label);
      if (own.length === 0) continue;
      const hit = own.filter((word) => textWords.has(word)).length;
      if (hit === 0) continue;
      let value = hit / own.length + hit / 10;
      if (wordingKey !== '' && label.toLowerCase() === wordingKey) value += 2;
      score = Math.max(score, value);
    }
    if (score > 0) scored.push({ name: entry.name, score });
  }
  scored.sort(
    (a, b) => b.score - a.score || a.name.length - b.name.length || a.name.localeCompare(b.name),
  );
  const names = scored.map((s) => s.name);
  return (current ? [current, ...names] : names).slice(0, limit);
}
