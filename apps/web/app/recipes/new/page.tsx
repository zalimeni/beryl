import type { Metadata } from 'next';
import { SiteHeader } from '../../../components/site-header';
import { requireRole } from '../../../lib/auth/session';
import { RECIPE_EDITOR_ROLES } from '../../../lib/recipes/access';
import { emptyValues } from '../../../lib/recipes/validate';
import { RecipeForm } from '../recipe-form';

export const metadata: Metadata = { title: 'Add recipe · Beryl' };

export default async function NewRecipePage() {
  const member = await requireRole(RECIPE_EDITOR_ROLES);
  return (
    <>
      <SiteHeader role={member.role} />
      <main className="page recipes-page">
        <h1>Add recipe</h1>
        <RecipeForm recipeId={null} initialValues={emptyValues} cancelHref="/recipes" />
      </main>
    </>
  );
}
