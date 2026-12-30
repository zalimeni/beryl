import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { after } from 'next/server';
import { FixWithClaude } from '../../../../components/fix-with-claude/fix-with-claude';
import { loadConnectorLastUsed } from '../../../../lib/connector/queries';
import { Notice } from '../../../../components/ui/notice';
import { PARTIAL_FLAG } from '../../../../lib/recipes/import/messages';
import { Card } from '../../../../components/ui/card';
import { Page } from '../../../../components/ui/page';
import { RolePill } from '../../../../components/ui/pill';
import { valuesForLine } from '../../../../lib/corrections/fix-reading';
import { requireRole } from '../../../../lib/auth/session';
import { recipeStatus } from '../../../../lib/recipes/options';
import { RECIPE_EDITOR_ROLES } from '../../../../lib/recipes/access';
import { isWebAddress, sourceLabel } from '../../../../lib/recipes/format';
import { BUY_AS_SHORT } from '../../../../lib/recipes/buy-as-overrides';
import { groupBySection } from '../../../../lib/recipes/ingredients-text';
import { tagHref } from '../../../../lib/recipes/filters';
import { createRecipesClient } from '../../../../lib/recipes/db';
import { signRecipeImages } from '../../../../lib/recipes/images/storage';
import { fulfilPictureWanted } from '../../../../lib/recipes/images/wanted';
import { getRecipe } from '../../../../lib/recipes/queries';
import { hasOpenPartialFlag, listLinesToFixIds } from '../../../../lib/attention/queries';
import { describeFlag, fixLinkFor } from '../../../../lib/recipes/review';
import { missingPartsLabel, missingPartsOf } from '../../../../lib/attention/missing-parts';
import { readFixParams, recipeOnlyHref } from '../../../../lib/nav/redirects';
import { SAVED_PARAM } from '../../../../lib/recipes/draft';
import { recipeIdsWithSource } from '../../../../lib/recipe-sources/queries';
import { CoursePills } from '../course-pills';
import { SourceDataLink } from '../source-data';
import { QuickActions } from '../quick-actions';
import { ClearRecipeDraft } from './clear-draft';
import { BatchChips, BatchProvider, ScaledLine, ServesNote } from './batch';
import { recipeSummary } from './summary';
import { RecipeActionBar } from './action-bar';
import { RecipePicture } from './recipe-picture';
import { StockMarker } from './stock-marker';
import { loadReviewStock } from '../../../../lib/groceries/review-stock';
import { stockLevelFor } from '../../../../lib/groceries/review-stock-input';
import { SharePanel } from './share-panel';
import { isShared } from '../../../../lib/sharing/mutations';
import { CookFocus } from './cook-focus';
import { CookSteps } from './cook-steps';
import { TimerBar } from './cook-timers';
import { getCookStats } from '../../../../lib/cooked/queries';
import { dateLabel } from '../../../../lib/plan/format';
import { ReportImportButton } from '../../../../components/feedback-button';
import { LineCheck } from '../../corrections/line-check';
import { loadTextLineIds } from '../../../../lib/corrections/text-lines';
import { TextLineUndo } from './text-line';
import { VOICE } from '../../../../lib/voice/phrases';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  // getRecipe is cached per request, so the page does not load it twice.
  // Role checks happen in the page. A visitor with no access gets no title.
  const found = await getRecipe(id).catch(() => null);
  return { title: found ? `${found.recipe.title} · Beryl` : 'Recipe · Beryl' };
}

export default async function RecipePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  // The role check and the recipe load run together. A redirect drops the load.
  const [, found] = await Promise.all([requireRole(RECIPE_EDITOR_ROLES), getRecipe(id)]);
  if (!found) notFound();
  const [
    stats,
    linesToFix,
    incomplete,
    pictures,
    withSource,
    stock,
    connectorLastUsed,
    shared,
    textLines,
  ] = await Promise.all([
    getCookStats(found.recipe.id),
    listLinesToFixIds(found.recipe.id),
    hasOpenPartialFlag(found.recipe.id),
    // A short-lived signed address, made for this view. Empty when the recipe has no picture.
    createRecipesClient().then((client) => {
      // A share asked for a picture (picture_wanted_at): fetch it once after
      // the page is sent, so the page never waits on the source site. It
      // shows from the next view.
      if (found.recipe.picture_wanted_at !== null) {
        after(() => fulfilPictureWanted(client, found.recipe));
      }
      return signRecipeImages(client, [found.recipe], 'main');
    }),
    // Only whether a source is kept. The content loads when the sheet opens.
    recipeIdsWithSource([found.recipe.id]),
    // The stock level of each pantry ingredient, for the small marker. A failed read
    // leaves the markers unset: the page still opens.
    loadReviewStock(
      found.ingredients.flatMap((l) =>
        l.canonical_ingredient_id ? [l.canonical_ingredient_id] : [],
      ),
    ).catch(() => null),
    // When Claude last used the connector, for the Fix with Claude hint.
    loadConnectorLastUsed(),
    // Whether the recipe has an active share link. The link itself is never stored.
    isShared(found.recipe.id),
    // Lines marked "Not an ingredient" show as plain text.
    loadTextLineIds(found.recipe.id),
  ]);
  const { recipe, ingredients } = found;
  const linked = readFixParams(query);
  const now = new Date();

  const source = sourceLabel(recipe.source_name, recipe.source_url);
  const groups = groupBySection(ingredients);
  const missing = missingPartsLabel(
    missingPartsOf(
      ingredients.map((line) => line.original_text),
      recipe.steps,
    ),
  );

  return (
    <Page title={recipe.title} back={{ href: '/recipes', label: 'All recipes' }}>
      <ClearRecipeDraft recipeId={recipe.id} flag={query[SAVED_PARAM]} />
      <p className="recipe-summary">
        {recipeSummary({ ...recipe, status: recipeStatus(recipe.status) })}
      </p>
      <CookFocus recipeId={recipe.id} title={recipe.title} />
      <TimerBar recipeId={recipe.id} />
      {incomplete ? (
        <Notice role="status">
          <p>{PARTIAL_FLAG}</p>
          <p>
            <Link href={recipeOnlyHref(recipe.id)}>See it in To fix</Link>
          </p>
        </Notice>
      ) : null}
      {missing ? (
        <Notice role="status">
          <p>{missing}.</p>
          <p>
            <Link href={`/recipes/${recipe.id}/edit`}>Edit</Link>
          </p>
        </Notice>
      ) : null}

      <BatchProvider servings={recipe.servings}>
        <BatchChips />

        <section aria-labelledby="ingredients-heading">
          <h2 id="ingredients-heading">
            Ingredients <ServesNote />
          </h2>
          {groups.length === 0 ? <p className="hint">{VOICE.noneWrittenDown}</p> : null}
          {groups.length > 0 ? (
            <Card>
              {groups.map((group, index) => (
                <div key={`${group.section ?? 'none'}-${index}`}>
                  {group.section ? <h3 className="section-name">{group.section}</h3> : null}
                  <ul className="ingredients">
                    {group.lines.map((line) => {
                      if (textLines.has(line.id)) {
                        return (
                          <li key={line.id} id={`line-${line.id}`} className="line-as-text">
                            <div className="line-row">
                              <span className="line-text">{line.original_text}</span>
                              <TextLineUndo lineId={line.id} text={line.original_text} />
                            </div>
                          </li>
                        );
                      }
                      const flag = describeFlag(line);
                      const fix = fixLinkFor(line.id, linesToFix);
                      return (
                        <li
                          key={line.id}
                          id={`line-${line.id}`}
                          className={flag ? 'line-flagged' : undefined}
                        >
                          <div className="line-row">
                            <span className="line-text">
                              <ScaledLine
                                line={{
                                  originalText: line.original_text,
                                  quantity: line.quantity,
                                  quantityMax: line.quantity_max,
                                  unit: line.unit,
                                  item: line.canonical_name?.toLowerCase() ?? null,
                                }}
                                flagged={line.needs_review}
                              />
                            </span>
                            {line.buy_as ? (
                              <span className="kind-marker">
                                <span className="visually-hidden">Bought as: </span>
                                {BUY_AS_SHORT[line.buy_as]}
                              </span>
                            ) : null}
                            {line.canonical_ingredient_id && stock
                              ? (() => {
                                  const marker = stockLevelFor(
                                    line.canonical_ingredient_id,
                                    line.buy_as,
                                    stock,
                                    now,
                                  );
                                  return marker ? (
                                    <StockMarker
                                      ingredientId={line.canonical_ingredient_id}
                                      name={marker.name}
                                      level={marker.level}
                                    />
                                  ) : null;
                                })()
                              : null}
                            <LineCheck
                              lineId={line.id}
                              text={line.original_text}
                              initial={valuesForLine(line)}
                              flagged={line.needs_review}
                              reason={flag ? `${flag}.` : null}
                              fixFocus={fix.focus}
                              autoOpen={linked.lineId === line.id}
                              focus={linked.lineId === line.id ? linked.focus : null}
                              sourceRecipeId={withSource.has(recipe.id) ? recipe.id : null}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </Card>
          ) : null}
        </section>

        {linesToFix !== null && linesToFix.size > 0 ? (
          <FixWithClaude recipeId={recipe.id} connectorLastUsedAt={connectorLastUsed} />
        ) : null}

        <section aria-labelledby="steps-heading">
          <h2 id="steps-heading">Steps</h2>
          {recipe.steps.length === 0 ? <p className="hint">{VOICE.noneWrittenDown}</p> : null}
          <CookSteps recipeId={recipe.id} steps={recipe.steps} />
        </section>

        <div className="recipe-details">
          <QuickActions recipeId={recipe.id} status={recipeStatus(recipe.status)} />

          <div className="pill-row detail-pills">
            <RolePill role={recipe.role} />
          </div>

          <CoursePills courses={recipe.courses} />

          {recipe.tags.length > 0 ? (
            <nav aria-label="Tags">
              <ul className="pill-row tag-list" role="list">
                {recipe.tags.map((tag) => (
                  <li key={tag}>
                    <Link href={tagHref(tag)} className="pill pill-plain tag-pill">
                      {tag}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}

          <dl className="facts">
            <div>
              <dt>Last cooked</dt>
              <dd>
                {stats.lastCookedOn
                  ? `${dateLabel(stats.lastCookedOn)} (${stats.cookCount === 1 ? 'once' : `${stats.cookCount} times`})`
                  : 'Not yet'}
              </dd>
            </div>
            {source ? (
              <div>
                <dt>Source</dt>
                <dd>
                  {recipe.source_url && isWebAddress(recipe.source_url) ? (
                    <a href={recipe.source_url} rel="noopener noreferrer">
                      {source}
                    </a>
                  ) : (
                    source
                  )}
                </dd>
              </div>
            ) : null}
          </dl>

          {recipe.notes ? (
            <section aria-labelledby="notes-heading">
              <h2 id="notes-heading">Notes</h2>
              <p className="notes">{recipe.notes}</p>
            </section>
          ) : null}

          <RecipePicture src={pictures.get(recipe.id)} />

          <SharePanel recipeId={recipe.id} shared={shared} />

          {withSource.has(recipe.id) ? <SourceDataLink recipeId={recipe.id} /> : null}
          {withSource.has(recipe.id) || recipe.source_url ? (
            <ReportImportButton recipeId={recipe.id} />
          ) : null}
        </div>

        <RecipeActionBar recipeId={recipe.id} hasIngredients={groups.length > 0} />
      </BatchProvider>
    </Page>
  );
}
