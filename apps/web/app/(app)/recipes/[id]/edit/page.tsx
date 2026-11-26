import { joinTags } from '@beryl/core';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Page } from '../../../../../components/ui/page';
import { requireRole } from '../../../../../lib/auth/session';
import { RECIPE_EDITOR_ROLES } from '../../../../../lib/recipes/access';
import { overridesFromLines } from '../../../../../lib/recipes/buy-as-overrides';
import { ingredientsToText } from '../../../../../lib/recipes/ingredients-text';
import { getRecipe } from '../../../../../lib/recipes/queries';
import { joinSteps } from '../../../../../lib/recipes/steps';
import type { RecipeFormValues } from '../../../../../lib/recipes/validate';
import { DeleteRecipeForm } from '../../delete-recipe-form';
import { RecipeForm } from '../../recipe-form';

export const metadata: Metadata = { title: 'Edit recipe · Beryl' };

export default async function EditRecipePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // The role check and the recipe load run together. A redirect drops the load.
  const [, found] = await Promise.all([requireRole(RECIPE_EDITOR_ROLES), getRecipe(id)]);
  if (!found) notFound();
  const { recipe, ingredients } = found;

  // The ingredients text is rebuilt from each line's original text and
  // section, so saving without changes keeps every line's text. The save
  // reads each line again, but save_recipe keeps the reading of a line a
  // person fixed when its text is unchanged (see docs/recipes.md).
  const values: RecipeFormValues = {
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
    ingredients: ingredientsToText(ingredients),
    steps: joinSteps(recipe.steps),
    tags: joinTags(recipe.tags),
    courses: recipe.courses.join(','),
    buyAs: overridesFromLines(ingredients),
    excludeFromFixtures: recipe.exclude_from_fixtures ? 'on' : '',
  };

  return (
    <Page back={{ href: `/recipes/${recipe.id}`, label: 'Recipe' }}>
      <RecipeForm
        recipeId={recipe.id}
        initialValues={values}
        cancelHref={`/recipes/${recipe.id}`}
      />
      <DeleteRecipeForm recipeId={recipe.id} title={recipe.title} />
    </Page>
  );
}
