import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteHeader } from '../../../components/site-header';
import { Page } from '../../../components/ui/page';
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
      <Page title="Add recipe">
        <p>
          <Link href="/recipes/import">Import from a web address</Link> instead of typing it in.
        </p>
        <RecipeForm recipeId={null} initialValues={emptyValues} cancelHref="/recipes" />
      </Page>
    </>
  );
}
