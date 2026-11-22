import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageIntro } from '../../../components/page-intro';
import { Page } from '../../../components/ui/page';
import { SkeletonCards } from '../../../components/ui/skeleton';
import { requireRole } from '../../../lib/auth/session';
import { readImportParams, type SearchParamsInput } from '../../../lib/import/params';
import { TO_FIX_ID } from '../../../lib/nav/redirects';
import { TAB_ROLES } from '../../../lib/nav/tabs';
import { pickIntro } from '../../../lib/voice/intros';
import '../recipes/recipes.css';
import { ImportForm } from './import-form';
import { InstagramSection } from './instagram-section';
import { PaprikaSection } from './paprika-section';
import { ToFixSection } from './to-fix/to-fix-section';

export const metadata: Metadata = { title: 'Import · Beryl' };

// The Instagram import action runs on this page's function. It reads up to
// 50 posts one at a time and stops starting new ones after 240 seconds, so
// it needs more than the default limit. Seconds.
export const maxDuration = 300;

// The intro line is picked at random for each visit, so never cache the page.
export const dynamic = 'force-dynamic';

// This page reads `?url=` to fill the link field and nothing more. It never
// fetches a page itself. A fetch starts only when the person presses the
// button in the form, through that form's server action. Keep it that way: see
// lib/import/params.ts and its test.
export default async function ImportPage({
  searchParams,
}: {
  searchParams: Promise<SearchParamsInput>;
}) {
  // Convenience check, with the same roles that decide who sees the tab. The
  // import action checks the role again, and row-level security guards the data.
  const [, params] = await Promise.all([requireRole(TAB_ROLES.import), searchParams]);
  const { prefillUrl, pinnedRecipeId, limit } = readImportParams(params);

  return (
    <Page>
      <PageIntro pose="sheet">{pickIntro('import')}</PageIntro>

      <section aria-labelledby="link-heading">
        <h2 id="link-heading">Add from a link</h2>
        {/* The key makes a new `?url=` start a fresh field, not keep the old one. */}
        <ImportForm key={prefillUrl} initialUrl={prefillUrl} />
      </section>

      <PaprikaSection />

      <InstagramSection />

      <section id={TO_FIX_ID} aria-labelledby="to-fix-heading" className="to-fix">
        <h2 id="to-fix-heading">To fix</h2>
        <Suspense fallback={<SkeletonCards count={2} lines={3} />}>
          <ToFixSection limit={limit} pinnedRecipeId={pinnedRecipeId} />
        </Suspense>
      </section>
    </Page>
  );
}
