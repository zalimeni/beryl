// Where a Leftovers entry probably came from. Pure.

/** The plan rows this reads. */
export interface SourceRow {
  readonly id: string;
  readonly plannedOn: string;
  readonly slot: string;
  readonly recipeId: string | null;
  readonly recipeTitle: string;
}

export interface LeftoversSource {
  readonly recipeTitle: string;
  readonly day: string;
}

/**
 * The latest earlier meal in `rows` that is the same recipe and not itself
 * Leftovers, or null when none is known. There is no stored link (see
 * docs/plan.md), so this is a guess from the shown week: a source in an
 * earlier week, or one cooked off the plan, gives null and the card says
 * only "Leftovers".
 */
export function leftoversSource(
  entry: SourceRow,
  rows: readonly SourceRow[],
): LeftoversSource | null {
  if (entry.slot !== 'leftovers' || entry.recipeId === null) return null;
  const earlier = rows
    .filter(
      (row) =>
        row.recipeId === entry.recipeId &&
        row.slot !== 'leftovers' &&
        row.plannedOn < entry.plannedOn,
    )
    .sort((a, b) => b.plannedOn.localeCompare(a.plannedOn));
  const found = earlier[0];
  return found ? { recipeTitle: found.recipeTitle, day: found.plannedOn } : null;
}
