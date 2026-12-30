// Turn an extracted recipe into the editor's starting values. Pure.
//
// Everything stays plain text. The editor shows it in form fields, and React
// escapes it wherever it is displayed. Nothing here builds markup.

import { sourceUrlVariants, type ExtractedRecipe } from '@beryl/core';
import { DEFAULT_ROLE } from '../options';
import { joinSteps } from '../steps';
import { emptyValues, type RecipeFormValues } from '../validate';

/** Imported recipes start as "to try", never as "keep". */
export const IMPORT_STATUS = 'to_try' as const;

/**
 * The editor values for an imported recipe. Unattended minutes stay empty on
 * purpose: see the time rule in docs/recipes.md. The role keeps its default.
 */
export function prefillValues(recipe: ExtractedRecipe): RecipeFormValues {
  return {
    ...emptyValues,
    title: recipe.title,
    sourceName: recipe.sourceName ?? '',
    sourceUrl: recipe.sourceUrl ?? '',
    servings: recipe.servings?.toString() ?? '',
    activeMinutes: recipe.activeMinutes?.toString() ?? '',
    unattendedMinutes: '',
    role: DEFAULT_ROLE,
    status: IMPORT_STATUS,
    notes: '',
    ingredients: recipe.ingredients.join('\n'),
    steps: joinSteps(recipe.steps),
  };
}

// The "same page" rule lives in @beryl/core, so the connector shares it.
export { sourceUrlVariants };
