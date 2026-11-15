import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteHeader } from '../../components/site-header';
import { Page } from '../../components/ui/page';
import { requireRole } from '../../lib/auth/session';
import { formatDate } from '../../lib/attention/dates';
import { detailEntries } from '../../lib/attention/detail';
import { kindLabel } from '../../lib/attention/kinds';
import { describeLine } from '../../lib/attention/line-view';
import { nextRecipeLimit, parseRecipeLimit } from '../../lib/attention/paging';
import { countPhrase, summarySentence } from '../../lib/attention/plural';
import {
  listFlaggedRecipes,
  listIngredientNames,
  listOpenItems,
  listResolvedItems,
  OPEN_ITEMS_LIMIT,
  type AttentionListItem,
  type FlaggedRecipe,
} from '../../lib/attention/queries';
import { getAttentionSummary } from '../../lib/attention/summary';
import { RECIPE_EDITOR_ROLES } from '../../lib/recipes/access';
import { isUuid } from '../../lib/recipes/queries';
import { ResolveItemForm } from './item-actions';
import { LineActions } from './line-actions';
import './attention.css';

export const metadata: Metadata = { title: 'Needs attention · Beryl' };

const INGREDIENT_LIST_ID = 'attention-ingredients';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function AttentionPage({ searchParams }: { searchParams: SearchParams }) {
  // Convenience check. RLS returns no rows to any other role.
  const member = await requireRole(RECIPE_EDITOR_ROLES);

  const params = await searchParams;
  const limit = parseRecipeLimit(params.limit);
  const recipeParam = Array.isArray(params.recipe) ? params.recipe[0] : params.recipe;
  const pinnedId = recipeParam !== undefined && isUuid(recipeParam) ? recipeParam : null;

  const [flagged, open, resolved, ingredientNames, summary] = await Promise.all([
    listFlaggedRecipes(limit, pinnedId),
    listOpenItems(),
    listResolvedItems(),
    listIngredientNames(),
    getAttentionSummary(),
  ]);

  const nothing = flagged.recipes.length === 0 && open.items.length === 0;
  const sentence = summary ? summarySentence(summary) : null;

  return (
    <>
      <SiteHeader role={member.role} />
      <Page title="Needs attention" className="attention-page">
        {sentence ? <p className="hint">{sentence}</p> : null}
        {nothing ? (
          <p className="empty">Nothing needs attention.</p>
        ) : (
          <p className="hint">
            Nothing here is urgent. Anything you leave stays saved and still works.
          </p>
        )}

        {flagged.recipes.length > 0 ? (
          <section aria-labelledby="lines-heading">
            <h2 id="lines-heading">Ingredient lines to check</h2>
            <datalist id={INGREDIENT_LIST_ID}>
              {ingredientNames.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
            {flagged.recipes.map((recipe) => (
              <RecipeLines key={recipe.id} recipe={recipe} />
            ))}
            {flagged.hasMore ? (
              <p className="show-more">
                <Link
                  href={`/attention?${new URLSearchParams({
                    limit: String(nextRecipeLimit(limit)),
                    ...(pinnedId ? { recipe: pinnedId } : {}),
                  })}`}
                  className="btn btn-secondary"
                  scroll={false}
                >
                  Show more recipes
                </Link>
              </p>
            ) : null}
          </section>
        ) : null}

        {open.items.length > 0 ? (
          <section aria-labelledby="items-heading">
            <h2 id="items-heading">Other items</h2>
            <ul className="items">
              {open.items.map((item) => (
                <ItemCard key={item.id} item={item} open />
              ))}
            </ul>
            {open.hasMore ? (
              <p className="hint">
                Showing the newest {OPEN_ITEMS_LIMIT}. Resolve some to see the rest.
              </p>
            ) : null}
          </section>
        ) : null}

        {resolved.length > 0 ? (
          <section aria-labelledby="resolved-heading">
            <details className="disclosure">
              <summary>
                <h2 id="resolved-heading" className="inline-heading">
                  Recently resolved ({resolved.length})
                </h2>
              </summary>
              <ul className="items">
                {resolved.map((item) => (
                  <ItemCard key={item.id} item={item} open={false} />
                ))}
              </ul>
            </details>
          </section>
        ) : null}
      </Page>
    </>
  );
}

function RecipeLines({ recipe }: { recipe: FlaggedRecipe }) {
  const headingId = `recipe-heading-${recipe.id}`;
  return (
    <section id={`recipe-${recipe.id}`} aria-labelledby={headingId} className="recipe-group card">
      <h3 id={headingId}>
        <Link href={`/recipes/${recipe.id}`}>{recipe.title}</Link>
        <span className="count">{countPhrase(recipe.lines.length, 'line')}</span>
      </h3>
      <ul className="lines">
        {recipe.lines.map((line) => {
          const view = describeLine(line);
          return (
            <li key={line.id} className="line">
              <p className="original">{line.original_text}</p>
              <p className="flag">{view.reason}</p>
              <dl className="read">
                {view.fields.map((field) => (
                  <div key={field.label}>
                    <dt>{field.label}</dt>
                    <dd>{field.value}</dd>
                  </div>
                ))}
              </dl>
              <LineActions
                lineId={line.id}
                recipeId={recipe.id}
                item={view.item}
                listId={INGREDIENT_LIST_ID}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ItemCard({ item, open }: { item: AttentionListItem; open: boolean }) {
  const entries = detailEntries(item.detail);
  return (
    <li className="item card">
      <p className="item-kind">{kindLabel(item.kind)}</p>
      <p className="item-summary">{item.summary}</p>
      {item.recipe_id && item.recipe_title ? (
        <p className="hint">
          Recipe: <Link href={`/recipes/${item.recipe_id}`}>{item.recipe_title}</Link>
        </p>
      ) : null}
      {entries.length > 0 ? (
        <dl className="detail">
          {entries.map((entry, index) => (
            <div key={`${index}-${entry.label}`}>
              <dt>{entry.label}</dt>
              <dd>
                {entry.href ? (
                  <a href={entry.href} rel="noopener noreferrer">
                    {entry.value}
                  </a>
                ) : (
                  entry.value
                )}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      <p className="hint">
        Added <time dateTime={item.created_at}>{formatDate(item.created_at)}</time>
        {item.resolved_at ? (
          <>
            {' · '}Resolved <time dateTime={item.resolved_at}>{formatDate(item.resolved_at)}</time>
          </>
        ) : null}
      </p>
      {open ? <ResolveItemForm itemId={item.id} /> : null}
    </li>
  );
}
