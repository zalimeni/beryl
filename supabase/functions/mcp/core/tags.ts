// GENERATED from packages/core/src/paprika/tags.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// The rules for recipe tags. Pure.
//
// The editor and the Paprika import both use these, and the database checks
// the same rules (public.is_tag_set). A tag is lowercase, 1 to 40
// characters, with single spaces and none at either end. It has no comma,
// because the editor writes tags as one comma-separated field, and no
// control character. A recipe has at most 20 tags and none repeats.

export const TAG_LIMITS = {
  /** Tags on one recipe, at most. */
  tags: 20,
  /** Characters (code points) in one tag, at most. */
  length: 40,
} as const;

// Control characters, which the database refuses too.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

/** The number of characters as the database counts them: code points. */
function charCount(text: string): number {
  return [...text].length;
}

/**
 * Clean one tag: lowercase, with runs of white space made one space and
 * none at either end. Returns null when nothing is left, or when it breaks a
 * rule: too long, a comma, or a control character.
 */
export function normalizeTag(raw: string): string | null {
  const tag = raw.replace(/\s+/g, ' ').trim().toLowerCase();
  if (tag === '' || charCount(tag) > TAG_LIMITS.length) return null;
  if (tag.includes(',') || CONTROL.test(tag)) return null;
  return tag;
}

export interface CleanedTags {
  /** Valid tags in first-seen order, with no repeats, at most TAG_LIMITS.tags. */
  tags: string[];
  /** Tags left out: not valid, or past the limit. Repeats are not counted. */
  dropped: number;
}

/**
 * Clean a list of tags from an untrusted source. A tag that breaks a rule is
 * left out and counted, rather than failing the whole list. A repeat, after
 * cleaning, is merged. Tags past the limit are left out and counted.
 */
export function cleanTags(raw: readonly string[]): CleanedTags {
  const tags: string[] = [];
  let dropped = 0;
  for (const item of raw) {
    if (item.trim() === '') continue;
    const tag = normalizeTag(item);
    if (tag === null) dropped += 1;
    else if (tags.includes(tag)) continue;
    else if (tags.length >= TAG_LIMITS.tags) dropped += 1;
    else tags.push(tag);
  }
  return { tags, dropped };
}

/** Split the editor's tags field on commas. Empty parts are dropped. */
export function splitTagText(text: string): string[] {
  return text.split(',').filter((part) => part.trim() !== '');
}

/** Write tags as the editor's field shows them: joined with a comma and a space. */
export function joinTags(tags: readonly string[]): string {
  return tags.join(', ');
}
