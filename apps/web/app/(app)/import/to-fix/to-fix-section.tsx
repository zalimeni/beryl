import Link from 'next/link';
import { formatDate } from '../../../../lib/attention/dates';
import { detailEntries } from '../../../../lib/attention/detail';
import { splitCaption } from '../../../../lib/instagram/caption-detail';
import { itemLabel } from '../../../../lib/attention/kinds';
import { valuesForLine } from '../../../../lib/corrections/fix-reading';
import { describeLine } from '../../../../lib/attention/line-view';
import { countPhrase, summarySentence } from '../../../../lib/attention/plural';
import {
  INCOMPLETE_RECIPES_LIMIT,
  listFlaggedRecipes,
  listIncompleteRecipes,
  listIngredientNames,
  listOpenItems,
  listUnmatchedWordings,
  loadWordingLines,
  loadHouseholdTimeZone,
  listResolvedItems,
  OPEN_ITEMS_LIMIT,
  UNMATCHED_WORDINGS_LIMIT,
  type AttentionListItem,
  type FlaggedRecipe,
  type IncompleteRecipe,
  type UnmatchedWording,
  type WordingLine,
} from '../../../../lib/attention/queries';
import { getAttentionSummary } from '../../../../lib/attention/summary';
import { NEW_INGREDIENTS_ID, showMoreHref, toFixHref } from '../../../../lib/nav/redirects';
import { ReportImportButton } from '../../../../components/feedback-button';
import { DeleteRecipeForm } from '../../recipes/delete-recipe-form';
import { SourceDataLink } from '../../recipes/source-data';
import { recipeIdsWithSource } from '../../../../lib/recipe-sources/queries';
import { canOfferReplace, IMPORT_AGAIN_KIND } from '../../../../lib/attention/replace-item';
import { missingPartsLabel } from '../../../../lib/attention/missing-parts';
import { DetailValue } from './detail-value';
import { ImportAgainForms, ReopenItemForm, ResolveItemForm } from './item-actions';
import { LineFixer } from '../../corrections/line-fixer';
import { LineActions, MatchForm, NewIngredientForm } from './line-actions';
import { ToFixNotice } from './notice';
import { RematchForm } from './rematch-form';
import './to-fix.css';
import { VOICE } from '../../../../lib/voice/phrases';

const INGREDIENT_LIST_ID = 'attention-ingredients';
const NO_WORDINGS = { wordings: [], hasMore: false };
const NO_INCOMPLETE = { recipes: [], hasMore: false };

interface ToFixSectionProps {
  /** How many recipes with flagged lines to show. */
  limit: number;
  /** A recipe to show first, even past the limit, or null. */
  pinnedRecipeId: string | null;
  /** Show only this recipe's items, with a "Show all" link, or null for the whole list. */
  onlyRecipeId: string | null;
}

/**
 * The things to fix: ingredient lines that need a check, and other items such
 * as failed imports. It sits on the To fix tab of Recipes behind `Suspense`, so
 * the tabs show at once and this fills in when its queries finish. The page has
 * already checked the role, and RLS returns no rows to any other role.
 */
export async function ToFixSection({ limit, pinnedRecipeId, onlyRecipeId }: ToFixSectionProps) {
  const [flagged, unmatched, incomplete, open, resolved, ingredientNames, summary, timeZone] =
    await Promise.all([
      // With `onlyRecipeId` the pinned recipe is the only one wanted, so no more are read.
      listFlaggedRecipes(onlyRecipeId ? 0 : limit, onlyRecipeId ?? pinnedRecipeId),
      onlyRecipeId ? NO_WORDINGS : listUnmatchedWordings(UNMATCHED_WORDINGS_LIMIT),
      onlyRecipeId ? NO_INCOMPLETE : listIncompleteRecipes(INCOMPLETE_RECIPES_LIMIT),
      listOpenItems(),
      onlyRecipeId ? [] : listResolvedItems(),
      listIngredientNames(),
      getAttentionSummary(),
      loadHouseholdTimeZone(),
    ]);

  if (onlyRecipeId) {
    open.items = open.items.filter((item) => item.recipe_id === onlyRecipeId);
    flagged.hasMore = false;
  }

  // The text and reading of the line behind each new wording, for its sheet.
  const wordingLines = await loadWordingLines(unmatched.wordings.map((w) => w.lineId));

  // Which of these recipes keep their source, for the "Source data" links.
  const withSource = await recipeIdsWithSource([
    ...flagged.recipes.map((recipe) => recipe.id),
    ...open.items.flatMap((item) => (item.recipe_id ? [item.recipe_id] : [])),
  ]);

  const nothing =
    flagged.recipes.length === 0 &&
    unmatched.wordings.length === 0 &&
    incomplete.recipes.length === 0 &&
    open.items.length === 0;
  const needsNames = flagged.recipes.length > 0 || unmatched.wordings.length > 0;
  // The count from the summary covers wordings past the limit too.
  const wordingCount = summary?.unmatchedWordings ?? unmatched.wordings.length;
  const sentence = summary ? summarySentence(summary) : null;

  return (
    <ToFixNotice>
      {sentence ? <p className="hint">{sentence}</p> : null}
      {onlyRecipeId ? (
        <p className="show-more">
          <Link href={toFixHref()} className="btn btn-secondary">
            Show all
          </Link>
        </p>
      ) : (
        <RematchForm />
      )}

      {nothing ? (
        <div className="empty">
          <p>{VOICE.allInOrder} Nothing needs attention.</p>
        </div>
      ) : (
        <p className="hint">
          {VOICE.noRush} Nothing here is urgent. Anything you leave stays saved and still works.
        </p>
      )}

      {needsNames ? (
        <datalist id={INGREDIENT_LIST_ID}>
          {ingredientNames.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      ) : null}

      {flagged.recipes.length > 0 ? (
        <section aria-labelledby="lines-heading">
          <h3 id="lines-heading">Ingredient lines to check</h3>
          {flagged.recipes.map((recipe) => (
            <RecipeLines key={recipe.id} recipe={recipe} hasSource={withSource.has(recipe.id)} />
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

      {unmatched.wordings.length > 0 ? (
        <section id={NEW_INGREDIENTS_ID} aria-labelledby="wordings-heading">
          <h3 id="wordings-heading">New ingredients</h3>
          <p className="hint">
            {countPhrase(wordingCount, 'wording')} not in the catalog yet. Match each one once, and
            every recipe that uses it is sorted.
          </p>
          <div className="wordings card">
            <ul className="lines">
              {unmatched.wordings.map((wording) => (
                <WordingRow
                  key={wording.item}
                  wording={wording}
                  line={wordingLines.get(wording.lineId)}
                />
              ))}
            </ul>
          </div>
          {unmatched.hasMore ? (
            <p className="hint">
              Showing the {UNMATCHED_WORDINGS_LIMIT} most used. Match some to see the rest.
            </p>
          ) : null}
        </section>
      ) : null}

      {incomplete.recipes.length > 0 ? (
        <section aria-labelledby="incomplete-heading">
          <h3 id="incomplete-heading">Recipes with no ingredients or method</h3>
          <p className="hint">
            A recipe with neither is left out of the recipe list. Add what is missing, or delete it.
          </p>
          <ul className="items">
            {incomplete.recipes.map((recipe) => (
              <IncompleteRow key={recipe.id} recipe={recipe} />
            ))}
          </ul>
          {incomplete.hasMore ? (
            <p className="hint">
              Showing the first {INCOMPLETE_RECIPES_LIMIT}. Fix or delete some to see the rest.
            </p>
          ) : null}
        </section>
      ) : null}

      {open.items.length > 0 ? (
        <section aria-labelledby="items-heading">
          <h3 id="items-heading">Other items</h3>
          <ul className="items">
            {open.items.map((item) => (
              <ItemCard
                key={item.id}
                item={item}
                open
                timeZone={timeZone}
                hasSource={item.recipe_id !== null && withSource.has(item.recipe_id)}
              />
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

/** One recipe with a missing part: what is missing, a link to the editor, and Delete. */
function IncompleteRow({ recipe }: { recipe: IncompleteRecipe }) {
  return (
    <li className="item card">
      <p className="item-summary">
        <Link href={`/recipes/${recipe.id}`}>{recipe.title}</Link>
      </p>
      <p className="flag">{missingPartsLabel(recipe)}</p>
      <p>
        <Link href={`/recipes/${recipe.id}/edit`} className="btn btn-secondary">
          Edit
        </Link>
      </p>
      <DeleteRecipeForm recipeId={recipe.id} title={recipe.title} />
    </li>
  );
}

function RecipeLines({ recipe, hasSource }: { recipe: FlaggedRecipe; hasSource: boolean }) {
  const headingId = `recipe-heading-${recipe.id}`;
  return (
    <section id={`recipe-${recipe.id}`} aria-labelledby={headingId} className="recipe-group card">
      <h4 id={headingId}>
        <Link href={`/recipes/${recipe.id}`}>{recipe.title}</Link>
        <span className="count">{countPhrase(recipe.lines.length, 'line')}</span>
      </h4>
      {hasSource ? <ReportImportButton recipeId={recipe.id} /> : null}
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
                text={line.original_text}
                item={view.item}
                listId={INGREDIENT_LIST_ID}
                fixValues={valuesForLine(line)}
                sourceRecipeId={hasSource ? recipe.id : null}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * One wording not in the catalog, with the ways to add it. "Fix line" opens
 * the sheet for one line of the wording, with its ingredient pills. Saving it
 * with an ingredient remembers the wording, so the other lines match too.
 */
function WordingRow({ wording, line }: { wording: UnmatchedWording; line?: WordingLine }) {
  return (
    <li className="line">
      <p className="original">{wording.item}</p>
      <p className="hint">
        {countPhrase(wording.lines, 'line')} in {countPhrase(wording.recipes, 'recipe')}
      </p>
      <div className="line-actions">
        {line ? (
          <div className="action-row">
            <LineFixer
              lineId={wording.lineId}
              text={line.text}
              fixValues={line.fixValues}
              rememberWording
            />
          </div>
        ) : null}
        <MatchForm
          lineId={wording.lineId}
          item={wording.item}
          listId={INGREDIENT_LIST_ID}
          rememberAlways
        />
        <NewIngredientForm lineId={wording.lineId} item={wording.item} rememberAlways />
      </div>
    </li>
  );
}

function ItemCard({
  item,
  open,
  timeZone,
  hasSource = false,
}: {
  item: AttentionListItem;
  open: boolean;
  /** True when the item's recipe keeps its source. Shows the "Source data" link. */
  hasSource?: boolean;
  /** The household time zone for the dates, or null for UTC. */
  timeZone: string | null;
}) {
  const { caption, rest } = splitCaption(item.detail);
  const entries = detailEntries(rest);
  return (
    <li className="item card">
      <p className="item-kind">{itemLabel(item.kind, item.detail)}</p>
      <p className="item-summary">{item.summary}</p>
      {item.recipe_id && item.recipe_title ? (
        <p className="hint">
          Recipe: <Link href={`/recipes/${item.recipe_id}`}>{item.recipe_title}</Link>
        </p>
      ) : null}
      {hasSource && item.recipe_id ? <SourceDataLink recipeId={item.recipe_id} /> : null}
      {entries.length > 0 ? (
        <dl className="detail">
          {entries.map((entry, index) => (
            <div key={`${index}-${entry.label}`}>
              <dt>{entry.label}</dt>
              <dd>
                <DetailValue entry={entry} />
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {caption !== null ? (
        <details className="disclosure">
          <summary>Caption from the post</summary>
          <div className="disclosure-body">
            <p className="caption-text">{caption}</p>
          </div>
        </details>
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
      {open && item.kind === 'import_failed' ? (
        <p>
          <ReportImportButton recipeId={item.recipe_id} itemId={item.id} />
        </p>
      ) : null}
      {open && item.kind === IMPORT_AGAIN_KIND ? (
        <ImportAgainForms itemId={item.id} canReplace={canOfferReplace(item)} />
      ) : open ? (
        <ResolveItemForm itemId={item.id} />
      ) : (
        <ReopenItemForm itemId={item.id} />
      )}
    </li>
  );
}
