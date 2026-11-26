// Plain words for what a recipe is missing (#401). Pure.

export interface MissingParts {
  readonly missingIngredients: boolean;
  readonly missingSteps: boolean;
}

/** "No ingredients yet", "No method yet", or "No ingredients or method yet". Null when neither is missing. */
export function missingPartsLabel(parts: MissingParts): string | null {
  if (parts.missingIngredients && parts.missingSteps) return 'No ingredients or method yet';
  if (parts.missingIngredients) return 'No ingredients yet';
  if (parts.missingSteps) return 'No method yet';
  return null;
}

/** What a recipe is missing, from its ingredient texts and steps. Blank text counts as nothing. Same rule as `recipe_list`. */
export function missingPartsOf(
  ingredientTexts: readonly string[],
  steps: readonly (string | null)[],
): MissingParts {
  const has = (text: string | null) => (text ?? '').trim() !== '';
  return {
    missingIngredients: !ingredientTexts.some(has),
    missingSteps: !steps.some(has),
  };
}
