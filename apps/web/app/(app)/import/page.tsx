import type { Metadata } from 'next';
import Link from 'next/link';
import { PageIntro } from '../../../components/page-intro';
import { RecentRunList, SharedRuns, WatchRuns } from '../../../components/recent-runs';
import { Page } from '../../../components/ui/page';
import { requireRole } from '../../../lib/auth/session';
import { listRecentRuns } from '../../../lib/import-log/progress-db';
import { readImportParams, type SearchParamsInput } from '../../../lib/import/params';
import { RECIPE_EDITOR_ROLES } from '../../../lib/recipes/access';
import { pickIntro } from '../../../lib/voice/intros';
import '../recipes/recipes.css';
import { ImportForm } from './import-form';
import { InstagramSection } from './instagram-section';
import { PaprikaSection } from './paprika-section';
export const unstable_dynamicStaleTime = 0;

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
  const [viewer, params] = await Promise.all([requireRole(RECIPE_EDITOR_ROLES), searchParams]);
  const { prefillUrl } = readImportParams(params);
  // Not awaited: each list streams in under its section. It never rejects.
  const runs = listRecentRuns(viewer.userId);

  return (
    <Page back={{ href: '/recipes', label: 'Recipes' }}>
      <PageIntro pose="sheet">{pickIntro('import')}</PageIntro>

      <section aria-labelledby="link-heading">
        <h2 id="link-heading">Add from a link</h2>
        {/* The key makes a new `?url=` start a fresh field, not keep the old one. */}
        <ImportForm key={prefillUrl} initialUrl={prefillUrl} />
        <RecentRunList runs={runs} source="link" />
      </section>

      <PaprikaSection runs={runs} />

      <InstagramSection runs={runs} />

      {/* Shares have no input here: they come from the share sheet (docs/add-recipes-async.md). */}
      <SharedRuns runs={runs} />
      <WatchRuns runs={runs} />

      <p>
        <Link href="/import/log">Import log</Link>
      </p>
    </Page>
  );
}
