// Whether a replace would write the same values that are already stored.
// Pure. A re-import that changes nothing must not rewrite the recipe, so
// `updated_at` stays as it was and the second run of a file is a no-op.

import type { RecipeIngredientRow } from '@beryl/core';
import { splitSteps } from '../steps';
import type { RecipeInput } from '../validate';

/** A stored recipe and its lines, as `save_recipe` would read them back. */
export interface StoredRecipe {
  title: string;
  source_name: string | null;
  source_url: string | null;
  servings: number | null;
  steps: string[];
  notes: string | null;
  active_minutes: number | null;
  unattended_minutes: number | null;
  role: string;
  status: string;
  rating: number | null;
  tags: string[];
  courses: string[];
  exclude_from_fixtures: boolean;
  lines: Array<Omit<RecipeIngredientRow, 'item'> & { item: string | null }>;
}

const same = <T>(a: readonly T[], b: readonly T[]): boolean =>
  a.length === b.length && a.every((value, at) => value === b[at]);

/** The item as the database stores it: lowercase, spaces collapsed, null when blank. */
const storedItem = (item: string | null): string | null => {
  const text = (item ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  return text === '' ? null : text;
};

const num = (value: number | string | null): number | null =>
  value === null ? null : Number(value);

/** True when saving `input` and `rows` over `stored` would change nothing. */
export function isUnchanged(
  stored: StoredRecipe,
  input: RecipeInput,
  rows: readonly RecipeIngredientRow[],
): boolean {
  if (
    stored.title !== input.title ||
    stored.source_name !== input.sourceName ||
    stored.source_url !== input.sourceUrl ||
    stored.servings !== input.servings ||
    stored.notes !== input.notes ||
    stored.active_minutes !== input.activeMinutes ||
    stored.unattended_minutes !== input.unattendedMinutes ||
    stored.role !== input.role ||
    stored.status !== input.status ||
    stored.rating !== input.rating ||
    stored.exclude_from_fixtures !== input.excludeFromFixtures
  ) {
    return false;
  }
  if (!same(stored.steps, splitSteps(input.steps))) return false;
  if (!same(stored.tags, input.tags) || !same(stored.courses, input.courses)) return false;
  if (stored.lines.length !== rows.length) return false;
  return rows.every((row, at) => {
    const line = stored.lines[at]!;
    return (
      line.position === row.position &&
      line.section === row.section &&
      line.original_text === row.original_text &&
      num(line.quantity) === num(row.quantity) &&
      num(line.quantity_max) === num(row.quantity_max) &&
      line.unit === row.unit &&
      line.canonical_ingredient_id === row.canonical_ingredient_id &&
      line.note === row.note &&
      line.needs_review === row.needs_review &&
      storedItem(line.item) === storedItem(row.item) &&
      line.flag_only_unmatched === row.flag_only_unmatched
    );
  });
}
