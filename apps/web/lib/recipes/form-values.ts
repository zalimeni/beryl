// The editor's form values for a stored recipe. Pure.

import { joinTags } from '@beryl/core';
import { overridesFromLines } from './buy-as-overrides';
import { ingredientsToText, type StoredLine } from './ingredients-text';
import { joinSteps } from './steps';
import type { RecipeIngredientRow, RecipeRow } from './types';
import type { RecipeFormValues } from './validate';

/**
 * The ingredients text is rebuilt from each line's original text and section,
 * so saving without changes keeps every line's text. `ingredients` may be
 * given to replace the text, as a split does.
 */
export function recipeToFormValues(
  recipe: RecipeRow,
  ingredients: readonly RecipeIngredientRow[],
  textLines: readonly StoredLine[] = ingredients,
): RecipeFormValues {
  return {
    title: recipe.title,
    sourceName: recipe.source_name ?? '',
    sourceUrl: recipe.source_url ?? '',
    servings: recipe.servings?.toString() ?? '',
    activeMinutes: recipe.active_minutes?.toString() ?? '',
    unattendedMinutes: recipe.unattended_minutes?.toString() ?? '',
    role: recipe.role,
    status: recipe.status,
    rating: recipe.rating?.toString() ?? '',
    notes: recipe.notes ?? '',
    ingredients: ingredientsToText(textLines),
    steps: joinSteps(recipe.steps),
    tags: joinTags(recipe.tags),
    courses: recipe.courses.join(','),
    buyAs: overridesFromLines(ingredients),
    excludeFromFixtures: recipe.exclude_from_fixtures ? 'on' : '',
  };
}
