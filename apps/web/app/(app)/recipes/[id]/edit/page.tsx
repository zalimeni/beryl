import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Page } from '../../../../../components/ui/page';
import { requireRole } from '../../../../../lib/auth/session';
import { RECIPE_EDITOR_ROLES } from '../../../../../lib/recipes/access';
import { recipeToFormValues } from '../../../../../lib/recipes/form-values';
import { createRecipesClient } from '../../../../../lib/recipes/db';
import { signRecipeImages } from '../../../../../lib/recipes/images/storage';
import { getRecipe } from '../../../../../lib/recipes/queries';
import { DeleteRecipeForm } from '../../delete-recipe-form';
import { RecipeForm } from '../../recipe-form';
import { PictureSection } from './picture-section';
import './picture-section.css';
export const unstable_dynamicStaleTime = 0;

export const metadata: Metadata = { title: 'Edit recipe · Beryl' };

// The picture actions on this page fetch a page and a picture (8 s each at most) and re-encode.
export const maxDuration = 60;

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
  const values = recipeToFormValues(recipe, ingredients);
  // A short-lived signed address for the current picture, if there is one.
  const signed = await signRecipeImages(await createRecipesClient(), [recipe], 'main');
  const hasLink = /^https?:\/\//i.test(recipe.source_url?.trim() ?? '');

  return (
    <Page back={{ href: `/recipes/${recipe.id}`, label: 'Recipe' }}>
      <RecipeForm
        recipeId={recipe.id}
        initialValues={values}
        cancelHref={`/recipes/${recipe.id}`}
      />
      <PictureSection recipeId={recipe.id} src={signed.get(recipe.id)} hasLink={hasLink} />
      <DeleteRecipeForm recipeId={recipe.id} title={recipe.title} />
    </Page>
  );
}
