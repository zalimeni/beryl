// Read and write the recipe list's query string. Pure.

import { normalizeTag } from '@beryl/core';
import type { RecipeCourse, RecipeRole, RecipeStatus } from './types';
import { isRecipeCourse, isRecipeRole } from './options';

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

/**
 * Review choices in the list's filter. A recipe is reviewed once a person
 * saves it in the editor. Changing its status, one or many, does not count.
 * An import leaves it not reviewed.
 */
export const REVIEW_FILTERS = ['no', 'yes'] as const;
export type ReviewFilter = (typeof REVIEW_FILTERS)[number];

export const REVIEW_FILTER_LABELS: Readonly<Record<ReviewFilter, string>> = {
  no: 'Not reviewed yet',
  yes: 'Reviewed',
};

export const PAGE_SIZE = 20;
/** The most recipes the list shows. A larger `limit` is cut to this. */
export const MAX_LIMIT = 1000;
export const MAX_QUERY_LENGTH = 100;
export const MAX_ACTIVE_MINUTES_FILTER = 10_080;

export interface RecipeFilters {
  /** Search text, matched against titles, sources, notes, and ingredients. Empty means no search. */
  q: string;
  status: StatusFilter;
  role: RecipeRole | null;
  /** Show recipes with at most this many active minutes. Null means any. */
  maxActive: number | null;
  /** Show only recipes not reviewed (`no`) or reviewed (`yes`). Null means any. */
  reviewed: ReviewFilter | null;
  /** Show only recipes with this tag, cleaned with the tag rules. Null means any. */
  tag: string | null;
  /** Show only recipes with this course. Null means any. */
  course: RecipeCourse | null;
  /** True in select mode, where rows are checkboxes for a bulk status change. */
  select: boolean;
  /** How many recipes to show. Grows by PAGE_SIZE with "Load more", up to MAX_LIMIT. */
  limit: number;
}

export type SearchParamsInput = Readonly<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

/**
 * The query string with every empty parameter left out, or null when none is
 * empty. A form with scripting off sends each field, empty or not, so the
 * page uses this to redirect to the clean address. A parameter with a value
 * is kept as it is, in its order.
 */
export function withoutEmptyParams(params: SearchParamsInput): string | null {
  const kept = new URLSearchParams();
  let dropped = false;
  for (const [name, raw] of Object.entries(params)) {
    for (const value of Array.isArray(raw) ? raw : [raw]) {
      if (value === undefined || value === '') dropped = dropped || value === '';
      else kept.append(name, value);
    }
  }
  if (!dropped) return null;
  const query = kept.toString();
  return query === '' ? '' : `?${query}`;
}

function wholeNumber(raw: string, min: number, max: number): number | null {
  if (!/^\d{1,6}$/.test(raw.trim())) return null;
  const value = Number(raw);
  return value >= min && value <= max ? value : null;
}

/** The page size from the query string: at least PAGE_SIZE, cut to MAX_LIMIT. */
function pageLimit(raw: string): number {
  if (!/^\d+$/.test(raw.trim())) return PAGE_SIZE;
  const value = Number(raw);
  return value < PAGE_SIZE ? PAGE_SIZE : Math.min(value, MAX_LIMIT);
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
  const reviewedRaw = first(params.reviewed);
  const courseRaw = first(params.course);
  return {
    q: first(params.q).replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY_LENGTH),
    status: (STATUS_FILTERS as readonly string[]).includes(statusRaw)
      ? (statusRaw as StatusFilter)
      : 'active',
    role: isRecipeRole(roleRaw) ? roleRaw : null,
    maxActive: wholeNumber(first(params.maxActive), 0, MAX_ACTIVE_MINUTES_FILTER),
    reviewed: (REVIEW_FILTERS as readonly string[]).includes(reviewedRaw)
      ? (reviewedRaw as ReviewFilter)
      : null,
    tag: normalizeTag(first(params.tag)),
    course: isRecipeCourse(courseRaw) ? courseRaw : null,
    select: first(params.select) === '1',
    limit: pageLimit(first(params.limit)),
  };
}

/**
 * What follows the list: a "Load more" link to `limit`, a note that the list
 * is at MAX_LIMIT while more recipes match, or nothing at the end.
 */
export type ListPaging = { kind: 'more'; limit: number } | { kind: 'cap' } | { kind: 'end' };

export function listPaging(filters: RecipeFilters, hasMore: boolean): ListPaging {
  if (!hasMore) return { kind: 'end' };
  if (filters.limit >= MAX_LIMIT) return { kind: 'cap' };
  return { kind: 'more', limit: Math.min(filters.limit + PAGE_SIZE, MAX_LIMIT) };
}

/** True when any filter other than the page size and select mode differs from the default. */
export function hasActiveFilters(filters: RecipeFilters): boolean {
  return (
    filters.q !== '' ||
    filters.status !== 'active' ||
    filters.role !== null ||
    filters.maxActive !== null ||
    filters.reviewed !== null ||
    filters.tag !== null ||
    filters.course !== null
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
  if (merged.reviewed !== null) params.set('reviewed', merged.reviewed);
  if (merged.tag !== null) params.set('tag', merged.tag);
  if (merged.course !== null) params.set('course', merged.course);
  if (merged.select) params.set('select', '1');
  if (merged.limit !== PAGE_SIZE) params.set('limit', String(merged.limit));
  const query = params.toString();
  return query === '' ? '' : `?${query}`;
}

/** The list filtered by one tag, with every other filter at its default. */
export function tagHref(tag: string): string {
  const params = new URLSearchParams({ tag });
  return `/recipes?${params.toString()}`;
}

/** The list filtered by one course, with every other filter at its default. */
export function courseHref(course: RecipeCourse): string {
  const params = new URLSearchParams({ course });
  return `/recipes?${params.toString()}`;
}

// Shared with the connector, so both search the same way.
export { escapeLikePattern, MAX_SEARCH_WORDS, searchPatterns, tagArrayElement } from '@beryl/core';

/**
 * A key for the results of a search: the filters without the page size and
 * select mode. The results show their loading state when this changes, which
 * is a new search. It does not change for "Load more" or for entering and
 * leaving select mode, so the list stays on screen and in place.
 */
export function searchKey(filters: RecipeFilters): string {
  return filtersToQuery(filters, { limit: PAGE_SIZE, select: false });
}
