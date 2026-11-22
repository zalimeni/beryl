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
  role: string;
  maxActive: string;
  reviewed: string;
  course: string;
}

/** The field values that show `filters`. An unset filter is an empty string. */
export function searchFormValues(
  filters: Pick<RecipeFilters, 'q' | 'status' | 'role' | 'maxActive' | 'reviewed' | 'course'>,
): SearchFormValues {
  return {
    q: filters.q,
    status: filters.status,
    role: filters.role ?? '',
    maxActive: filters.maxActive === null ? '' : String(filters.maxActive),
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
