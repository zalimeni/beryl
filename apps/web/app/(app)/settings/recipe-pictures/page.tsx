import type { Metadata } from 'next';
import { Page } from '../../../../components/ui/page';
import { requireRole } from '../../../../lib/auth/session';
import { createRecipesClient } from '../../../../lib/recipes/db';
import { BACKFILL_LIMITS, countPictureCandidates } from '../../../../lib/recipes/images/backfill';
import { FetchPicturesForm } from './fetch-pictures-form';

export const metadata: Metadata = { title: 'Recipe pictures · Beryl' };

// A run fetches a page and a picture for each recipe, one after another.
export const maxDuration = 60;

export default async function RecipePicturesPage() {
  // The role check is a convenience: the policies decide who may change a recipe.
  const [, supabase] = await Promise.all([requireRole(['admin']), createRecipesClient()]);
  const waiting = await countPictureCandidates(supabase);
  return (
    <Page back={{ href: '/settings', label: 'Settings' }}>
      <p>
        Recipes saved before pictures were added can fetch theirs from their link. This tries the
        recipes that have a web link and no picture, a few at a time. A recipe whose page shows no
        usable picture is skipped. Admins only.
      </p>
      <p>
        {waiting === null
          ? 'Could not count the recipes waiting.'
          : `${waiting} ${waiting === 1 ? 'recipe is' : 'recipes are'} waiting.`}
      </p>
      <FetchPicturesForm
        choices={BACKFILL_LIMITS.perRun}
        defaultChoice={BACKFILL_LIMITS.defaultPerRun}
      />
    </Page>
  );
}
