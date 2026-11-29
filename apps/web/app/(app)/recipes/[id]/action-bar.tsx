'use client';

import { AddToGroceriesLink } from './batch';
import { CookedToday } from './cooked-today';

/**
 * The recipe page's sticky action bar (`.sticky-actions`, see docs/design.md):
 * two equal buttons above the tab bar. Add to groceries needs the batch
 * context, so the bar sits inside `BatchProvider`. With no ingredient lines
 * there is nothing to add, and Cooked today fills the bar.
 */
export function RecipeActionBar({
  recipeId,
  hasIngredients,
}: {
  recipeId: string;
  hasIngredients: boolean;
}) {
  return (
    <div className="sticky-actions" role="group" aria-label="Recipe actions">
      {hasIngredients ? <AddToGroceriesLink recipeId={recipeId} /> : null}
      <CookedToday recipeId={recipeId} bar />
    </div>
  );
}
