// GENERATED from packages/core/src/ingredients/match.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

import { singularizePhrase } from './singular.ts';
import { AND_IN_NAME } from './words.ts';

/** One row of `canonical_ingredients`, with its `ingredient_aliases`. */
export interface CatalogEntry {
  id: string;
  /** Lowercase singular name. */
  name: string;
  /** Lowercase aliases. */
  aliases: readonly string[];
}

/**
 * How an item matched.
 *
 * - `name`: the item equals a canonical name.
 * - `alias`: the item equals an alias.
 * - `singular`: equal after a plain singular/plural rule on both sides.
 * - `compound`: the item names two or more ingredients ("cumin and
 *   paprika"), each matched on its own. The id is the first one's.
 * - `none`: no match, or the match was ambiguous.
 */
export type MatchMethod = 'name' | 'alias' | 'singular' | 'compound' | 'none';

/** The result of matching one item. */
export interface CanonicalMatch {
  id: string | null;
  method: MatchMethod;
}

export interface CatalogIndex {
  names: ReadonlyMap<string, string | null>;
  aliases: ReadonlyMap<string, string | null>;
  /** Singular form of every name and alias. */
  singulars: ReadonlyMap<string, string | null>;
}

const normalizeKey = (text: string): string => text.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Add a key to a map. A key claimed by two different ingredients is stored
 * as null, which means "ambiguous": the matcher never picks one of them.
 */
function addKey(map: Map<string, string | null>, key: string, id: string): void {
  if (key === '') return;
  const existing = map.get(key);
  if (existing === undefined) map.set(key, id);
  else if (existing !== id) map.set(key, null);
}

/** Build the lookup once, then match many lines with `matchWithIndex`. */
export function buildCatalogIndex(catalog: readonly CatalogEntry[]): CatalogIndex {
  const names = new Map<string, string | null>();
  const aliases = new Map<string, string | null>();
  const singulars = new Map<string, string | null>();
  for (const entry of catalog) {
    const name = normalizeKey(entry.name);
    addKey(names, name, entry.id);
    addKey(singulars, singularizePhrase(name), entry.id);
    for (const alias of entry.aliases) {
      const key = normalizeKey(alias);
      addKey(aliases, key, entry.id);
      addKey(singulars, singularizePhrase(key), entry.id);
    }
  }
  return { names, aliases, singulars };
}

/**
 * Match an item to the catalog: exact name, then exact alias, then a plain
 * singular/plural rule. It never guesses. A key that two ingredients share
 * gives no match.
 */
export function matchWithIndex(item: string, index: CatalogIndex): CanonicalMatch {
  const key = normalizeKey(item);
  if (key === '') return { id: null, method: 'none' };
  const stages: [MatchMethod, ReadonlyMap<string, string | null>, string][] = [
    ['name', index.names, key],
    ['alias', index.aliases, key],
    ['singular', index.singulars, singularizePhrase(key)],
  ];
  for (const [method, map, lookup] of stages) {
    if (!map.has(lookup)) continue;
    const id = map.get(lookup) ?? null;
    return id === null ? { id: null, method: 'none' } : { id, method };
  }
  return { id: null, method: 'none' };
}

/** Match one item against a catalog. For many lines, build the index once instead. */
export function matchCanonical(item: string, catalog: readonly CatalogEntry[]): CanonicalMatch {
  return matchWithIndex(item, buildCatalogIndex(catalog));
}

/** "and", "&", "or", "and/or" between two words. */
const JOINER = /\s+(?:and\/or|and|or|&)\s+/i;

/**
 * The parts of an item that joins ingredients with "and", "&", "or", or
 * "and/or". Null when there is no joiner, a part is blank, or the item holds
 * a name such as "half and half" (see AND_IN_NAME).
 *
 * The flag rule gives every item this returns `multi-item` or
 * `alternative`, so a compound match never clears a line by itself.
 */
export function compoundParts(item: string): string[] | null {
  const key = normalizeKey(item);
  if (AND_IN_NAME.some((phrase) => key.includes(phrase))) return null;
  const parts = key.split(JOINER).map((part) => part.trim());
  if (parts.length < 2 || parts.some((part) => part === '')) return null;
  return parts;
}

/**
 * Match the item of a recipe line: `matchWithIndex` first, so a catalog
 * entry such as "salt and pepper" wins. When that finds nothing and the item
 * joins ingredients ("cumin and paprika"), each part must match on its own.
 * The line then points at the first part, with the method `compound`. A part
 * that does not match, such as a vague word ("spice"), gives no match.
 */
export function matchLineItem(item: string, index: CatalogIndex): CanonicalMatch {
  const whole = matchWithIndex(item, index);
  if (whole.id !== null) return whole;
  const parts = compoundParts(item);
  if (parts === null) return whole;
  const ids = parts.map((part) => matchWithIndex(part, index).id);
  const [first] = ids;
  if (first === undefined || first === null || ids.includes(null)) return whole;
  return { id: first, method: 'compound' };
}
