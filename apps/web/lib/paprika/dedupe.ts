// Duplicate rules for a Paprika import. Pure.
//
// A recipe is a duplicate when a saved recipe, in any status, has:
//   1. the same source address (a non-empty one), or
//   2. the same title and the same source name.
// Titles and names are compared after trimming, collapsing spaces, and
// lowercasing. An empty source name matches an empty source name.
// Recipes earlier in the same file count too.
//
// The title rule applies only when the draft or the saved recipe has no
// address. When both have addresses and they differ, they are different recipes.
//
// A match is then replaced (not edited), asked about (edited), or skipped (more
// than one saved recipe matches, or it was handled earlier in the batch).

import { normalizeText } from '@beryl/core';
import { sourceUrlVariants } from '../recipes/import/prefill';
import type { ExistingRecipe } from '../recipes/import/replace';

/** The columns a saved recipe is compared on. */
export interface KnownRecipe {
  title: string;
  source_name: string | null;
  source_url: string | null;
}

/** The title and source name as one comparison key. */
export function titleKey(title: string, sourceName: string | null): string {
  return `${normalizeText(title)}\u0000${normalizeText(sourceName ?? '')}`;
}

/** The addresses that count as the same page: as given, without a trailing slash, and with one. */
export function addressKeys(address: string | null): string[] {
  return address === null || address === '' ? [] : sourceUrlVariants([address]);
}

/** A saved recipe in the lookup. `existing` is what a replace needs to know about it. */
export interface SavedEntry extends KnownRecipe {
  existing?: ExistingRecipe;
}

/** What a draft matches. `seen` is a recipe handled earlier in this batch. */
export type Match =
  | { kind: 'none' }
  | { kind: 'seen' }
  | { kind: 'ambiguous' }
  | { kind: 'saved'; recipe: ExistingRecipe };

/** Everything seen so far: saved recipes, and recipes imported earlier in this run. */
export class KnownRecipes {
  private readonly addresses = new Map<string, SavedEntry[]>();
  private readonly titles = new Map<string, SavedEntry[]>();

  constructor(saved: readonly SavedEntry[] = []) {
    for (const entry of saved) this.put(entry);
  }

  private put(entry: SavedEntry): void {
    for (const key of addressKeys(entry.source_url)) push(this.addresses, key, entry);
    push(this.titles, titleKey(entry.title, entry.source_name), entry);
  }

  /** Note a recipe handled in this batch, so a repeat later in the file is skipped. */
  add(title: string, sourceName: string | null, sourceUrl: string | null): void {
    this.put({ title, source_name: sourceName, source_url: sourceUrl });
  }

  /**
   * What the draft matches. A source address is tried first. The title with
   * the source name is used only when the draft or the saved recipe has no
   * address. When more than one recipe matches, the answer is
   * `ambiguous`, and nothing is replaced.
   */
  find(title: string, sourceName: string | null, sourceUrl: string | null): Match {
    const byAddress = new Set(
      addressKeys(sourceUrl).flatMap((key) => this.addresses.get(key) ?? []),
    );
    // The title is a fallback for recipes with no address on one side. Two
    // recipes with different addresses are different recipes, whatever they
    // are called.
    const draftHasAddress = hasAddress(sourceUrl);
    const byTitle = (this.titles.get(titleKey(title, sourceName)) ?? []).filter(
      (entry) => !draftHasAddress || !hasAddress(entry.source_url),
    );
    const found = byAddress.size > 0 ? byAddress : new Set(byTitle);
    if (found.size === 0) return { kind: 'none' };
    if (found.size > 1) return { kind: 'ambiguous' };
    const [entry] = [...found];
    return entry?.existing ? { kind: 'saved', recipe: entry.existing } : { kind: 'seen' };
  }

  has(title: string, sourceName: string | null, sourceUrl: string | null): boolean {
    return this.find(title, sourceName, sourceUrl).kind !== 'none';
  }
}

const hasAddress = (address: string | null): boolean => (address ?? '').trim() !== '';

function push(map: Map<string, SavedEntry[]>, key: string, entry: SavedEntry): void {
  const list = map.get(key);
  if (list) list.push(entry);
  else map.set(key, [entry]);
}

/** Split values into groups whose total length stays within `maxChars`, so a lookup address stays short. */
export function chunkByLength(values: readonly string[], maxChars: number): string[][] {
  const groups: string[][] = [];
  let current: string[] = [];
  let size = 0;
  for (const value of values) {
    if (current.length > 0 && size + value.length > maxChars) {
      groups.push(current);
      current = [];
      size = 0;
    }
    current.push(value);
    size += value.length;
  }
  if (current.length > 0) groups.push(current);
  return groups;
}

/**
 * A case-insensitive pattern for PostgREST's `ilike(any)` list. `%`, `_`, and
 * `\` are escaped so the title matches literally. The pattern is then quoted,
 * so commas and parentheses in a title are safe.
 */
export function ilikeListValue(title: string): string {
  const pattern = title.replace(/[\\%_]/g, (char) => `\\${char}`);
  return `"${pattern.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}
