import { componentParts, findComponent } from '../ingredients/component';
import type { RecipeLineInput } from './combine';

/** What one recipe offers as parts of itself. */
export interface RecipeParts {
  /** The `section` of each ingredient line ("sauce"). */
  sectionNames: readonly (string | null)[];
  /** The method, one entry per step. */
  steps: readonly string[];
}

/** A recipe with the course `component`. */
export interface ComponentRecipe {
  id: string;
  title: string;
}

/**
 * Mark the lines that name a part made in their own recipe (#375). The parts
 * are the section headings of the recipe and the titles of component recipes
 * that its method names. It works out the mark when the review loads, so it
 * applies to every stored line, old or new, and needs no stored flag.
 * Pure. A recipe never counts as a part of itself.
 */
export function markMadeInRecipe(
  lines: readonly RecipeLineInput[],
  recipes: ReadonlyMap<string, RecipeParts>,
  componentRecipes: readonly ComponentRecipe[],
): RecipeLineInput[] {
  const parts = new Map(
    [...recipes].map(([id, recipe]) => [
      id,
      componentParts({
        sectionNames: recipe.sectionNames,
        steps: recipe.steps,
        componentTitles: componentRecipes.filter((c) => c.id !== id).map((c) => c.title),
      }),
    ]),
  );
  return lines.map((line) => {
    const found = parts.get(line.recipeId);
    const part = found ? findComponent(line.originalText, found) : null;
    return part === null ? line : { ...line, madeInRecipe: part };
  });
}
