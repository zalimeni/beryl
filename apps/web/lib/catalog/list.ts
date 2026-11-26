// The catalog cleanup list: which entries show, in what order, and on which
// page. Pure.

import { searchCatalog } from '@beryl/core';

/** Entries on one page. The catalog holds about five hundred. */
export const PAGE_SIZE = 25;

/** What uses one entry, from the `catalog_usage` view. */
export interface Usage {
  recipeLines: number;
  recipes: number;
  /** Aliases the entry owns. */
  aliases: number;
  preferences: number;
  queueRows: number;
  purchases: number;
  /** Nothing uses it, so it may be deleted. The database decides. */
  unused: boolean;
}

export interface CatalogItem {
  id: string;
  name: string;
  /** The other wordings that resolve to this entry. */
  aliases: string[];
  usage: Usage;
}

export interface CatalogQuery {
  q: string;
  /** Show only entries that no recipe uses. */
  noRecipe: boolean;
  /** 1 based. */
  page: number;
}

export interface CatalogPage {
  items: CatalogItem[];
  /** Entries that match, before paging. */
  total: number;
  page: number;
  pages: number;
}

type Params = Record<string, string | string[] | undefined>;
const first = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value;

/** The query from the address. Anything unexpected falls back to the default. */
export function parseQuery(params: Params): CatalogQuery {
  const page = Number(first(params.page));
  return {
    q: (first(params.q) ?? '').trim().slice(0, 100),
    noRecipe: first(params.unused) === '1',
    page: Number.isInteger(page) && page >= 1 && page <= 10_000 ? page : 1,
  };
}

/** The address query string for a query. Defaults are left out. */
export function queryString(query: CatalogQuery, overrides: Partial<CatalogQuery> = {}): string {
  const { q, noRecipe, page } = { ...query, ...overrides };
  const search = new URLSearchParams();
  if (q !== '') search.set('q', q);
  if (noRecipe) search.set('unused', '1');
  if (page > 1) search.set('page', String(page));
  const text = search.toString();
  return text === '' ? '' : `?${text}`;
}

const byName = (a: CatalogItem, b: CatalogItem) => a.name.localeCompare(b.name, 'en');

/**
 * One page of the list. With a search the best match is first. Without one the
 * list runs A to Z. A page past the end shows the last page.
 */
export function buildPage(items: readonly CatalogItem[], query: CatalogQuery): CatalogPage {
  const pool = query.noRecipe ? items.filter((item) => item.usage.recipes === 0) : items;
  let matched: CatalogItem[];
  if (query.q === '') {
    matched = [...pool].sort(byName);
  } else {
    const byId = new Map(pool.map((item) => [item.id, item]));
    matched = searchCatalog(pool, query.q).flatMap((hit) => byId.get(hit.id) ?? []);
  }
  const pages = Math.max(1, Math.ceil(matched.length / PAGE_SIZE));
  const page = Math.min(query.page, pages);
  return {
    items: matched.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    total: matched.length,
    page,
    pages,
  };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Why an entry cannot be deleted, in plain words. Empty when it can. Recipes
 * are not listed here: the page links to them.
 */
export function keptReasons(usage: Usage): string[] {
  const reasons: string[] = [];
  if (usage.aliases > 0) {
    reasons.push(`has ${plural(usage.aliases, 'other wording', 'other wordings')} of its own`);
  }
  if (usage.preferences > 0)
    reasons.push(`is in ${plural(usage.preferences, 'preference', 'preferences')}`);
  if (usage.queueRows > 0) reasons.push('is on the grocery list');
  if (usage.purchases > 0) reasons.push('is in the purchase history');
  return reasons;
}
