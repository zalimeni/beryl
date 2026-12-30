import type { Metadata } from 'next';
import Link from 'next/link';
import { basketRecipes, batchTimes } from '@beryl/core';
import { Notice } from '../../../../components/ui/notice';
import { Page } from '../../../../components/ui/page';
import { requireRole } from '../../../../lib/auth/session';
import { loadBasket } from '../../../../lib/groceries/basket';
import { loadReview } from '../../../../lib/groceries/review';
import { applyBatches, parseBatches, parseRecipeIds } from '../../../../lib/groceries/review-input';
import { loadReviewStock } from '../../../../lib/groceries/review-stock';
import { TAB_ROLES } from '../../../../lib/nav/tabs';
import { BasketRecipes } from './basket-recipes';
import { ReviewForm } from './review-form';
import '../groceries.css';
export const unstable_dynamicStaleTime = 0;

export const metadata: Metadata = { title: 'Review groceries · Beryl' };
// The open lines change with every send. Never serve a cached review.
export const dynamic = 'force-dynamic';

export default async function ReviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  // `?recipes=` names recipes directly. With none, the review is of the
  // household's basket (#390): every recipe added and not yet sent.
  const named = parseRecipeIds(query.recipes);
  const [, entries] = await Promise.all([
    requireRole(TAB_ROLES.groceries),
    named.length > 0 ? null : loadBasket(),
  ]);
  const basket = entries === null ? null : basketRecipes(entries);
  const ids = basket ? basket.recipeIds : named;
  const data = ids.length > 0 ? await loadReview(ids) : null;
  const back =
    ids.length === 1 && !basket
      ? { href: `/recipes/${ids[0]}`, label: 'Back to the recipe' }
      : basket
        ? { href: '/groceries', label: 'Groceries' }
        : { href: '/recipes', label: 'All recipes' };

  if (data === null || data.recipes.length === 0) {
    return (
      <Page back={back}>
        <Notice role="status">
          <p>
            {basket
              ? 'The basket is empty. Open a recipe and press Add to groceries.'
              : 'No recipe chosen. Open a recipe and press Add to groceries.'}
          </p>
          <p>
            <Link href="/recipes">All recipes</Link>
          </p>
        </Notice>
      </Page>
    );
  }

  // The stock answers and the interval, for the lines that name a catalog ingredient.
  const stock = await loadReviewStock(
    data.lines.flatMap((l) => (l.canonicalIngredientId ? [l.canonicalIngredientId] : [])),
  );
  const recipeIds = data.recipes.map((r) => r.id);
  const batches = basket
    ? Object.fromEntries(Object.entries(basket.batches).filter(([id]) => recipeIds.includes(id)))
    : parseBatches(query.batch, recipeIds);
  const batched = data.recipes.filter((r) => batches[r.id] !== undefined);
  return (
    <Page back={back}>
      <p className="hint">
        Have a look over the list before it goes.
        {basket ? '' : ` ${data.recipes.map((r) => r.title).join(', ')}.`}
      </p>
      {basket ? <BasketRecipes recipes={data.recipes} batches={batches} /> : null}
      {batched.length > 0 ? (
        <p className="hint">
          Batch size:{' '}
          {batched.map((r) => `${r.title} ${batchTimes(batches[r.id] as number)}`).join(', ')}.
        </p>
      ) : null}
      <ReviewForm
        key={recipeIds.join(',')}
        recipeIds={recipeIds}
        basket={entries === null ? [] : entries.map((e) => ({ id: e.id, batch: e.batch }))}
        batches={batches}
        lines={applyBatches(data.lines, batches)}
        openLines={data.openLines}
        stock={stock}
        nowIso={new Date().toISOString()}
        backHref={back.href}
        backLabel={back.label}
      />
    </Page>
  );
}
