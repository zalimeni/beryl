import type { Metadata } from 'next';
import { Suspense } from 'react';
import { FixWithClaude } from '../../../../components/fix-with-claude/fix-with-claude';
import { Page } from '../../../../components/ui/page';
import { SkeletonCards } from '../../../../components/ui/skeleton';
import { requireRole } from '../../../../lib/auth/session';
import { loadConnectorLastUsed } from '../../../../lib/connector/queries';
import { readImportParams, type SearchParamsInput } from '../../../../lib/import/params';
import { TO_FIX_ID } from '../../../../lib/nav/redirects';
import { RECIPE_EDITOR_ROLES } from '../../../../lib/recipes/access';
import { ToFixSection } from '../../import/to-fix/to-fix-section';
import { RecipeTabs } from '../recipe-tabs';
import { ToFixCount } from '../to-fix-count';
export const unstable_dynamicStaleTime = 0;

export const metadata: Metadata = { title: 'To fix · Beryl' };

// The list changes as lines are fixed, so never cache the page.
export const dynamic = 'force-dynamic';

// The things to fix, as a sub tab of Recipes. `?recipe=` pins one recipe first
// and `?only=` limits the list to one recipe, with a "Show all" link, and `?limit=` sets how many recipes show. Both are checked by
// `readImportParams`. The old `/attention` address, and `/import` with a
// `?recipe=` or `?limit=` value, lead here (see next.config.ts and
// lib/nav/redirects.ts).
export default async function ToFixPage({
  searchParams,
}: {
  searchParams: Promise<SearchParamsInput>;
}) {
  // Convenience check. The actions check the role again, and row-level
  // security guards the data.
  const [, params, connectorLastUsed] = await Promise.all([
    requireRole(RECIPE_EDITOR_ROLES),
    searchParams,
    loadConnectorLastUsed(),
  ]);
  const { pinnedRecipeId, onlyRecipeId, limit } = readImportParams(params);

  return (
    <Page>
      <RecipeTabs
        current="to-fix"
        count={
          <Suspense fallback={null}>
            <ToFixCount />
          </Suspense>
        }
      />
      <section id={TO_FIX_ID} aria-labelledby="to-fix-heading" className="to-fix">
        <h2 id="to-fix-heading">To fix</h2>
        <FixWithClaude connectorLastUsedAt={connectorLastUsed} />
        <Suspense fallback={<SkeletonCards count={2} lines={3} />}>
          <ToFixSection limit={limit} pinnedRecipeId={pinnedRecipeId} onlyRecipeId={onlyRecipeId} />
        </Suspense>
      </section>
    </Page>
  );
}
