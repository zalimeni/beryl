import Link from 'next/link';
import { formatDate } from '../../../../lib/attention/dates';
import { detailEntries } from '../../../../lib/attention/detail';
import { kindLabel } from '../../../../lib/attention/kinds';
import { valuesForLine } from '../../../../lib/corrections/fix-reading';
import { describeLine } from '../../../../lib/attention/line-view';
import { countPhrase, summarySentence } from '../../../../lib/attention/plural';
import {
  listFlaggedRecipes,
  listIngredientNames,
  listOpenItems,
  loadHouseholdTimeZone,
  listResolvedItems,
  OPEN_ITEMS_LIMIT,
  type AttentionListItem,
  type FlaggedRecipe,
} from '../../../../lib/attention/queries';
import { getAttentionSummary } from '../../../../lib/attention/summary';
import { showMoreHref } from '../../../../lib/nav/redirects';
import { ReopenItemForm, ResolveItemForm } from './item-actions';
import { LineActions } from './line-actions';
import { ToFixNotice } from './notice';
import './to-fix.css';
import { VOICE } from '../../../../lib/voice/phrases';

const INGREDIENT_LIST_ID = 'attention-ingredients';

interface ToFixSectionProps {
  /** How many recipes with flagged lines to show. */
  limit: number;
  /** A recipe to show first, even past the limit, or null. */
  pinnedRecipeId: string | null;
}

/**
 * The things to fix: ingredient lines that need a check, and other items such
 * as failed imports. It sits on the Import page behind `Suspense`, so the link
 * form shows at once and this fills in when its queries finish. The page has
 * already checked the role, and RLS returns no rows to any other role.
 */
export async function ToFixSection({ limit, pinnedRecipeId }: ToFixSectionProps) {
  const [flagged, open, resolved, ingredientNames, summary, timeZone] = await Promise.all([
    listFlaggedRecipes(limit, pinnedRecipeId),
    listOpenItems(),
    listResolvedItems(),
    listIngredientNames(),
    getAttentionSummary(),
    loadHouseholdTimeZone(),
  ]);

  const nothing = flagged.recipes.length === 0 && open.items.length === 0;
  const sentence = summary ? summarySentence(summary) : null;

  return (
    <ToFixNotice>
      {sentence ? <p className="hint">{sentence}</p> : null}
      {nothing ? (
        <p className="empty">{VOICE.allInOrder} Nothing needs attention.</p>
      ) : (
        <p className="hint">
          {VOICE.noRush} Nothing here is urgent. Anything you leave stays saved and still works.
        </p>
      )}

      {flagged.recipes.length > 0 ? (
        <section aria-labelledby="lines-heading">
          <h3 id="lines-heading">Ingredient lines to check</h3>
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
                href={showMoreHref(limit, pinnedRecipeId)}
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
          <h3 id="items-heading">Other items</h3>
          <ul className="items">
            {open.items.map((item) => (
              <ItemCard key={item.id} item={item} open timeZone={timeZone} />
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
              <h3 id="resolved-heading" className="inline-heading">
                Recently resolved ({resolved.length})
              </h3>
            </summary>
            <ul className="items">
              {resolved.map((item) => (
                <ItemCard key={item.id} item={item} open={false} timeZone={timeZone} />
              ))}
            </ul>
          </details>
        </section>
      ) : null}
    </ToFixNotice>
  );
}

function RecipeLines({ recipe }: { recipe: FlaggedRecipe }) {
  const headingId = `recipe-heading-${recipe.id}`;
  return (
    <section id={`recipe-${recipe.id}`} aria-labelledby={headingId} className="recipe-group card">
      <h4 id={headingId}>
        <Link href={`/recipes/${recipe.id}`}>{recipe.title}</Link>
        <span className="count">{countPhrase(recipe.lines.length, 'line')}</span>
      </h4>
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
                fixValues={valuesForLine(line)}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ItemCard({
  item,
  open,
  timeZone,
}: {
  item: AttentionListItem;
  open: boolean;
  /** The household time zone for the dates, or null for UTC. */
  timeZone: string | null;
}) {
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
        Added <time dateTime={item.created_at}>{formatDate(item.created_at, timeZone)}</time>
        {item.resolved_at ? (
          <>
            {' · '}Resolved{' '}
            <time dateTime={item.resolved_at}>{formatDate(item.resolved_at, timeZone)}</time>
          </>
        ) : null}
      </p>
      {open ? <ResolveItemForm itemId={item.id} /> : <ReopenItemForm itemId={item.id} />}
    </li>
  );
}
