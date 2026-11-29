import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FixWithClaude } from '../../../../components/fix-with-claude/fix-with-claude';
import { Notice } from '../../../../components/ui/notice';
import { PARTIAL_FLAG } from '../../../../lib/recipes/import/messages';
import { Card } from '../../../../components/ui/card';
import { Tile, Tiles } from '../../../../components/ui/definition-tile';
import { Page } from '../../../../components/ui/page';
import { RolePill, StatusPill } from '../../../../components/ui/pill';
import { valuesForLine } from '../../../../lib/corrections/fix-reading';
import { requireRole } from '../../../../lib/auth/session';
import { RECIPE_EDITOR_ROLES } from '../../../../lib/recipes/access';
import { formatMinutes, isWebAddress, sourceLabel } from '../../../../lib/recipes/format';
import { BUY_AS_SHORT } from '../../../../lib/recipes/buy-as-overrides';
import { groupBySection } from '../../../../lib/recipes/ingredients-text';
import { tagHref } from '../../../../lib/recipes/filters';
import { createRecipesClient } from '../../../../lib/recipes/db';
import { signRecipeImages } from '../../../../lib/recipes/images/storage';
import { getRecipe } from '../../../../lib/recipes/queries';
import { hasOpenPartialFlag, listLinesToFixIds } from '../../../../lib/attention/queries';
import { describeFlag, fixLinkFor } from '../../../../lib/recipes/review';
import { missingPartsLabel, missingPartsOf } from '../../../../lib/attention/missing-parts';
import { fixLineHref, readFixParams, recipeOnlyHref } from '../../../../lib/nav/redirects';
import { SAVED_PARAM } from '../../../../lib/recipes/draft';
import { recipeIdsWithSource } from '../../../../lib/recipe-sources/queries';
import { CoursePills } from '../course-pills';
import { SourceDataLink } from '../source-data';
import { QuickActions } from '../quick-actions';
import { ClearRecipeDraft } from './clear-draft';
import { AddToGroceriesLink, BatchProvider, ScaledLine } from './batch';
import { RecipePicture } from './recipe-picture';
import { CookedToday } from './cooked-today';
import { StockMarker } from './stock-marker';
import { loadReviewStock } from '../../../../lib/groceries/review-stock';
import { stockLevelFor } from '../../../../lib/groceries/review-stock-input';
import { CookFocus } from './cook-focus';
import { CookSteps } from './cook-steps';
import { TimerBar } from './cook-timers';
import { getCookStats } from '../../../../lib/cooked/queries';
import { dateLabel } from '../../../../lib/plan/format';
import { ReportImportButton } from '../../../../components/feedback-button';
import { LineCheck } from '../../corrections/line-check';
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
  const [stats, linesToFix, incomplete, pictures, withSource, stock] = await Promise.all([
    getCookStats(found.recipe.id),
    listLinesToFixIds(found.recipe.id),
    hasOpenPartialFlag(found.recipe.id),
    // A short-lived signed address, made for this view. Empty when the recipe has no picture.
    createRecipesClient().then((client) => signRecipeImages(client, [found.recipe], 'main')),
    // Only whether a source is kept. The content loads when the sheet opens.
    recipeIdsWithSource([found.recipe.id]),
    // The stock level of each pantry ingredient, for the small marker. A failed read
    // leaves the markers unset: the page still opens.
    loadReviewStock(
      found.ingredients.flatMap((l) =>
        l.canonical_ingredient_id ? [l.canonical_ingredient_id] : [],
      ),
    ).catch(() => null),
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
      <CookFocus recipeId={recipe.id} title={recipe.title} />
      <TimerBar recipeId={recipe.id} />
      <RecipePicture src={pictures.get(recipe.id)} />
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
      <div className="pill-row detail-pills">
        <StatusPill status={recipe.status} />
        <RolePill role={recipe.role} />
      </div>

      {recipe.active_minutes !== null || recipe.unattended_minutes !== null ? (
        <Tiles>
          {recipe.active_minutes !== null ? (
            <Tile label="Active time" value={formatMinutes(recipe.active_minutes)} />
          ) : null}
          {recipe.unattended_minutes !== null ? (
            <Tile label="Unattended time" value={formatMinutes(recipe.unattended_minutes)} />
          ) : null}
        </Tiles>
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

      <CookedToday recipeId={recipe.id} />

      <QuickActions recipeId={recipe.id} status={recipe.status} />

      {linesToFix !== null && linesToFix.size > 0 ? <FixWithClaude recipeId={recipe.id} /> : null}

      <BatchProvider servings={recipe.servings}>
        {groups.length > 0 ? (
          <p>
            <AddToGroceriesLink recipeId={recipe.id} />
          </p>
        ) : null}

        <section aria-labelledby="ingredients-heading">
          <h2 id="ingredients-heading">Ingredients</h2>
          {groups.length === 0 ? <p className="hint">{VOICE.noneWrittenDown}</p> : null}
          {groups.length > 0 ? (
            <Card>
              {groups.map((group, index) => (
                <div key={`${group.section ?? 'none'}-${index}`}>
                  {group.section ? <h3 className="section-name">{group.section}</h3> : null}
                  <ul className="ingredients">
                    {group.lines.map((line) => {
                      const flag = describeFlag(line);
                      const fix = fixLinkFor(line.id, linesToFix);
                      return (
                        <li key={line.id} id={`line-${line.id}`}>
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
                              autoOpen={linked.lineId === line.id}
                              focus={linked.lineId === line.id ? linked.focus : null}
                              sourceRecipeId={withSource.has(recipe.id) ? recipe.id : null}
                            />
                          </div>
                          {flag ? (
                            <p className="flag">
                              Check: {flag}.{' '}
                              <Link
                                href={fixLineHref(recipe.id, line.id, { focus: fix.focus })}
                                scroll={false}
                              >
                                {fix.label}
                              </Link>
                            </p>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </Card>
          ) : null}
        </section>
      </BatchProvider>

      <section aria-labelledby="steps-heading">
        <h2 id="steps-heading">Steps</h2>
        {recipe.steps.length === 0 ? <p className="hint">{VOICE.noneWrittenDown}</p> : null}
        <CookSteps recipeId={recipe.id} steps={recipe.steps} />
      </section>

      {recipe.notes ? (
        <section aria-labelledby="notes-heading">
          <h2 id="notes-heading">Notes</h2>
          <p className="notes">{recipe.notes}</p>
        </section>
      ) : null}

      {withSource.has(recipe.id) ? <SourceDataLink recipeId={recipe.id} /> : null}
      {withSource.has(recipe.id) || recipe.source_url ? (
        <ReportImportButton recipeId={recipe.id} />
      ) : null}
    </Page>
  );
}
