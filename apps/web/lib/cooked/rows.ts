// Rows and filters for cooking a whole meal. Pure.

export interface CookedRow {
  readonly cooked_on: string;
  readonly recipe_id: string;
  readonly plan_entry_id?: string;
}

/** A planned recipe, and its cooked-log row when it has one. */
export interface PlannedRecipe {
  readonly id: string;
  readonly recipeId: string;
  readonly cookedId: string | null;
}

/**
 * The cooked rows for a planned meal: its main, then its extras. A recipe
 * that is already cooked is left out, so one cooked extra does not block
 * the rest. All rows get the same day.
 */
export function cookedRowsFor(
  main: PlannedRecipe,
  extras: readonly PlannedRecipe[],
  cookedOn: string,
): CookedRow[] {
  return [main, ...extras]
    .filter((planned) => planned.cookedId === null)
    .map((planned) => ({
      cooked_on: cookedOn,
      recipe_id: planned.recipeId,
      plan_entry_id: planned.id,
    }));
}

/**
 * The PostgREST `or` filter that undoes one cooked row and the cooked rows
 * of the given extra plan entries. The ids are uuids read from the database.
 */
export function undoFilter(cookedId: string, extraEntryIds: readonly string[]): string {
  const base = `id.eq.${cookedId}`;
  return extraEntryIds.length > 0 ? `${base},plan_entry_id.in.(${extraEntryIds.join(',')})` : base;
}
