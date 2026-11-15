import type { Metadata } from 'next';
import { SiteHeader } from '../../../components/site-header';
import { Page } from '../../../components/ui/page';
import { requireRole } from '../../../lib/auth/session';
import { RECIPE_EDITOR_ROLES } from '../../../lib/recipes/access';
import { ImportForm } from './import-form';

export const metadata: Metadata = { title: 'Import recipe · Beryl' };

export default async function ImportRecipePage() {
  // Convenience check. The import action checks the role again, and
  // row-level security guards what can be saved.
  const member = await requireRole(RECIPE_EDITOR_ROLES);
  return (
    <>
      <SiteHeader role={member.role} />
      <Page title="Import a recipe">
        <ImportForm />
      </Page>
    </>
  );
}
