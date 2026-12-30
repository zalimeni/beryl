// How the recipe search form behaves with JavaScript on. Pure, so it is unit
// tested without a browser. Without JavaScript it is a plain GET form.

import type { RecipeFilters } from './filters';

/**
 * Whether a change to this control should send the form at once. Choosing from
 * a menu does: it is one deliberate act. Typing does not, because a search on
 * every key would flash the results while the person is still writing. Text
 * is sent with Enter or the Search button.
 */
export function submitsOnChange(control: { tagName: string }): boolean {
  return control.tagName.toUpperCase() === 'SELECT';
}

/** What each field of the form holds, as strings, for a set of filters. */
export interface SearchFormValues {
  q: string;
  status: string;
  time: string;
  source: string;
  sort: string;
  reviewed: string;
  course: string;
}

/** The field values that show `filters`. An unset filter is an empty string. */
export function searchFormValues(
  filters: Pick<RecipeFilters, 'q' | 'status' | 'time' | 'source' | 'sort' | 'reviewed' | 'course'>,
): SearchFormValues {
  return {
    q: filters.q,
    status: filters.status,
    time: filters.time ?? '',
    source: filters.source ?? '',
    sort: filters.sort,
    reviewed: filters.reviewed ?? '',
    course: filters.course ?? '',
  };
}

/** A field the form can set by name. */
interface Field {
  value: string;
}

/**
 * Put `values` into the form's fields, but only where a field differs, so a
 * field the person is typing in, which already matches, keeps its caret. The
 * page calls this when the address changes, so a link that clears the filters
 * also clears the fields. `field` finds a field by its name.
 */
export function syncFields(
  field: (name: keyof SearchFormValues) => Field | null,
  values: SearchFormValues,
): void {
  for (const name of Object.keys(values) as (keyof SearchFormValues)[]) {
    const control = field(name);
    if (control !== null && control.value !== values[name]) control.value = values[name];
  }
}

/** How long typing must pause before the list searches, in milliseconds. */
export const LIVE_SEARCH_DELAY_MS = 200;

/**
 * The address for a live search: the form's fields, with `overrides` set
 * over them and every empty value left out, as the page expects. The page
 * size is not a field, so a new search starts at the first page.
 */
export function liveSearchHref(
  fields: Iterable<[string, string]>,
  overrides: Readonly<Record<string, string>> = {},
): string {
  const params = new URLSearchParams();
  for (const [name, value] of fields) {
    if (name in overrides) continue;
    if (value !== '') params.append(name, value);
  }
  for (const [name, value] of Object.entries(overrides)) {
    if (value !== '') params.set(name, value);
  }
  const query = params.toString();
  return query === '' ? '/recipes' : `/recipes?${query}`;
}

/** What a typed search text is trimmed to before it is sent: white space squeezed, ends cut. */
export function liveSearchText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * The option to mark after an arrow key, or -1 for none. Down from none, or
 * from the last, goes to the first; up from none, or from the first, goes to
 * the last. The marker wraps.
 */
export function moveActive(current: number, count: number, key: 'ArrowDown' | 'ArrowUp'): number {
  if (count === 0) return -1;
  if (key === 'ArrowDown') return current < 0 || current >= count - 1 ? 0 : current + 1;
  return current <= 0 ? count - 1 : current - 1;
}
