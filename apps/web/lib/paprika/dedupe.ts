// Duplicate rules for a Paprika import. Pure.
//
// A recipe is a duplicate when a saved recipe, in any status, has:
//   1. the same source address (a non-empty one), or
//   2. the same title and the same source name.
// Titles and names are compared after trimming, collapsing spaces, and
// lowercasing. An empty source name matches an empty source name.
// Recipes earlier in the same file count too.

import { normalizeText } from '@beryl/core';
import { sourceUrlVariants } from '../recipes/import/prefill';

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

/** Everything seen so far: saved recipes, and recipes imported earlier in this run. */
export class KnownRecipes {
  private readonly addresses = new Set<string>();
  private readonly titles = new Set<string>();

  constructor(saved: readonly KnownRecipe[] = []) {
    for (const recipe of saved) this.add(recipe.title, recipe.source_name, recipe.source_url);
  }

  add(title: string, sourceName: string | null, sourceUrl: string | null): void {
    for (const key of addressKeys(sourceUrl)) this.addresses.add(key);
    this.titles.add(titleKey(title, sourceName));
  }

  has(title: string, sourceName: string | null, sourceUrl: string | null): boolean {
    if (addressKeys(sourceUrl).some((key) => this.addresses.has(key))) return true;
    return this.titles.has(titleKey(title, sourceName));
  }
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
