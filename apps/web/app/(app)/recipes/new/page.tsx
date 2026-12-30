import type { Metadata } from 'next';
import { PageIntro } from '../../../../components/page-intro';
import { Page } from '../../../../components/ui/page';
import { requireRole } from '../../../../lib/auth/session';
import { RECIPE_EDITOR_ROLES } from '../../../../lib/recipes/access';
import { pickIntro } from '../../../../lib/voice/intros';
import { emptyValues } from '../../../../lib/recipes/validate';
import { RecipeForm } from '../recipe-form';
import { ImportHint } from './import-hint';
export const unstable_dynamicStaleTime = 0;

export const metadata: Metadata = { title: 'Add recipe · Beryl' };

// The intro line is picked at random for each visit, so never cache the page.
export const dynamic = 'force-dynamic';

export default async function NewRecipePage() {
  await requireRole(RECIPE_EDITOR_ROLES);
  return (
    <Page back={{ href: '/recipes', label: 'All recipes' }}>
      <PageIntro pose="notepad">{pickIntro('addRecipe')}</PageIntro>
      <ImportHint />
      <RecipeForm recipeId={null} initialValues={emptyValues} cancelHref="/recipes" />
    </Page>
  );
}
