// Read and write the recipe list's query string. Pure.

import type { RecipeRole, RecipeStatus } from '../supabase/types/recipes';
import { isRecipeRole } from './options';

/** Status choices for the list. `active` hides retired recipes. */
export const STATUS_FILTERS = ['active', 'to_try', 'keep', 'retired', 'all'] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number];

export const STATUS_FILTER_LABELS: Readonly<Record<StatusFilter, string>> = {
  active: 'To try and keep',
  to_try: 'To try',
  keep: 'Keep',
  retired: 'Retired',
  all: 'All',
};

/**
 * Role choices in the list's filter. A recipe marked "either" suits both
 * uses, so it also shows under "quick" and "prep". The labels say so.
 */
export const ROLE_FILTER_LABELS: Readonly<Record<RecipeRole, string>> = {
  quick: 'Quick, or either',
  prep: 'Prep, or either',
  either: 'Either only',
};

export const PAGE_SIZE = 20;
export const MAX_LIMIT = 200;
export const MAX_QUERY_LENGTH = 100;
export const MAX_ACTIVE_MINUTES_FILTER = 10_080;

export interface RecipeFilters {
  /** Title search text. Empty means no search. */
  q: string;
  status: StatusFilter;
  role: RecipeRole | null;
  /** Show recipes with at most this many active minutes. Null means any. */
  maxActive: number | null;
  /** How many recipes to show. Grows by PAGE_SIZE with "Load more". */
  limit: number;
}

export type SearchParamsInput = Readonly<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

function wholeNumber(raw: string, min: number, max: number): number | null {
  if (!/^\d{1,6}$/.test(raw.trim())) return null;
  const value = Number(raw);
  return value >= min && value <= max ? value : null;
}

/** The statuses a filter choice stands for. Null means every status. */
export function statusesFor(filter: StatusFilter): RecipeStatus[] | null {
  switch (filter) {
    case 'active':
      return ['to_try', 'keep'];
    case 'all':
      return null;
    default:
      return [filter];
  }
}

/**
 * The recipe roles a role filter stands for. "quick" and "prep" also match
 * recipes marked "either". "either" matches only those.
 */
export function rolesFor(role: RecipeRole): RecipeRole[] {
  switch (role) {
    case 'quick':
      return ['quick', 'either'];
    case 'prep':
      return ['prep', 'either'];
    case 'either':
      return ['either'];
  }
}

/** Read the filters from the query string. Anything unusable falls back to its default. */
export function parseFilters(params: SearchParamsInput): RecipeFilters {
  const statusRaw = first(params.status);
  const roleRaw = first(params.role);
  const limit = wholeNumber(first(params.limit), PAGE_SIZE, MAX_LIMIT);
  return {
    q: first(params.q).replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY_LENGTH),
    status: (STATUS_FILTERS as readonly string[]).includes(statusRaw)
      ? (statusRaw as StatusFilter)
      : 'active',
    role: isRecipeRole(roleRaw) ? roleRaw : null,
    maxActive: wholeNumber(first(params.maxActive), 0, MAX_ACTIVE_MINUTES_FILTER),
    limit: limit ?? PAGE_SIZE,
  };
}

/** True when any filter other than the page size differs from the default. */
export function hasActiveFilters(filters: RecipeFilters): boolean {
  return (
    filters.q !== '' ||
    filters.status !== 'active' ||
    filters.role !== null ||
    filters.maxActive !== null
  );
}

/**
 * Write filters as a query string, leaving out defaults. Returns the string
 * with a leading "?", or "" when nothing differs from the default.
 */
export function filtersToQuery(
  filters: RecipeFilters,
  overrides: Partial<RecipeFilters> = {},
): string {
  const merged = { ...filters, ...overrides };
  const params = new URLSearchParams();
  if (merged.q !== '') params.set('q', merged.q);
  if (merged.status !== 'active') params.set('status', merged.status);
  if (merged.role !== null) params.set('role', merged.role);
  if (merged.maxActive !== null) params.set('maxActive', String(merged.maxActive));
  if (merged.limit !== PAGE_SIZE) params.set('limit', String(merged.limit));
  const query = params.toString();
  return query === '' ? '' : `?${query}`;
}

/**
 * Escape `%`, `_`, and `\` so typed text matches literally inside an
 * `ilike` pattern.
 */
export function escapeLikePattern(text: string): string {
  return text.replace(/[\\%_]/g, (char) => `\\${char}`);
}

/**
 * A key for the results of a search: the filters without the page size. The
 * results show their loading state when this changes, which is a new search.
 * It does not change for "Load more", so the list stays on screen and in
 * place while more recipes load.
 */
export function searchKey(filters: RecipeFilters): string {
  return filtersToQuery(filters, { limit: PAGE_SIZE });
}
