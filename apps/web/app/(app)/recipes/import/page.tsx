import type { Metadata } from 'next';
import { Page } from '../../../../components/ui/page';
import { requireRole } from '../../../../lib/auth/session';
import { RECIPE_EDITOR_ROLES } from '../../../../lib/recipes/access';
import { ImportForm } from './import-form';

export const metadata: Metadata = { title: 'Import recipe · Beryl' };

export default async function ImportRecipePage() {
  // Convenience check. The import action checks the role again, and
  // row-level security guards what can be saved.
  await requireRole(RECIPE_EDITOR_ROLES);
  return (
    <Page title="Import a recipe">
      <ImportForm />
    </Page>
  );
}
