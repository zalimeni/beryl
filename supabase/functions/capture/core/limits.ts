// GENERATED from packages/core/src/recipe-import/limits.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// Hard limits for imported text. A page is untrusted input, so every field
// is capped. When a limit cuts or drops data, the result carries a warning.

export const LIMITS = {
  title: 200,
  sourceName: 200,
  sourceUrl: 2000,
  ingredientLine: 300,
  ingredientLines: 100,
  step: 2000,
  steps: 100,
  /** Characters of JSON-LD text read from one page, all blocks together. */
  jsonLdChars: 500_000,
  /** JSON-LD blocks read from one page. */
  jsonLdBlocks: 20,
  /** Deepest bracket nesting a block may have. Real pages stay far below it. */
  jsonDepth: 50,
} as const;

export interface Truncated {
  text: string;
  /** True when the text was cut. */
  cut: boolean;
}

/** Cut text to at most `max` UTF-16 units without splitting a surrogate pair. */
export function truncateText(text: string, max: number): Truncated {
  if (text.length <= max) return { text, cut: false };
  let end = max;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return { text: text.slice(0, end).trimEnd(), cut: true };
}

/** A list of cleaned text lines, and what the limits did to it. */
export interface LimitedList {
  items: string[];
  /** Some entries were left out because the list was too long. */
  dropped: boolean;
  /** Some entries were cut because they were too long. */
  shortened: boolean;
}

/** Collect non-empty entries from `texts`, applying the count and length limits. */
export function limitList(
  texts: Iterable<string>,
  maxItems: number,
  maxLength: number,
): LimitedList {
  const result: LimitedList = { items: [], dropped: false, shortened: false };
  for (const text of texts) {
    if (text === '') continue;
    if (result.items.length >= maxItems) {
      result.dropped = true;
      break;
    }
    const cut = truncateText(text, maxLength);
    if (cut.cut) result.shortened = true;
    result.items.push(cut.text);
  }
  return result;
}
