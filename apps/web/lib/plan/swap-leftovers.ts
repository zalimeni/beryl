// Which Leftovers entries depend on a planned meal. Pure.

import { leftoversSource, type SourceRow } from './leftovers-source';

/**
 * The Leftovers entries that name `entry` as their source (#448). There is no
 * stored link (see docs/plan.md), so this uses the same rule as the card
 * (`leftoversSource`): a Leftovers entry of the same recipe on a later day,
 * whose latest earlier meal of that recipe that is not Leftovers is on the
 * day of `entry`. When another meal of the recipe stays on that day, the
 * leftovers still have a source after the swap, so they do not depend on it.
 * Oldest first.
 */
export function leftoversOf(entry: SourceRow, rows: readonly SourceRow[]): SourceRow[] {
  if (entry.slot === 'leftovers' || entry.recipeId === null) return [];
  const stays = rows.some(
    (row) =>
      row.id !== entry.id &&
      row.recipeId === entry.recipeId &&
      row.slot !== 'leftovers' &&
      row.plannedOn === entry.plannedOn,
  );
  if (stays) return [];
  return rows
    .filter(
      (row) =>
        row.slot === 'leftovers' &&
        row.recipeId === entry.recipeId &&
        row.plannedOn > entry.plannedOn &&
        leftoversSource(row, rows)?.day === entry.plannedOn,
    )
    .sort((a, b) => a.plannedOn.localeCompare(b.plannedOn));
}
