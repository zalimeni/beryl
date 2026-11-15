import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { SiteHeader } from '../../../components/site-header';
import { Card } from '../../../components/ui/card';
import { Tile, Tiles } from '../../../components/ui/definition-tile';
import { Page } from '../../../components/ui/page';
import { RolePill, StatusPill } from '../../../components/ui/pill';
import { requireRole } from '../../../lib/auth/session';
import { RECIPE_EDITOR_ROLES } from '../../../lib/recipes/access';
import {
  formatMinutes,
  formatRating,
  isWebAddress,
  sourceLabel,
} from '../../../lib/recipes/format';
import { groupBySection } from '../../../lib/recipes/ingredients-text';
import { getRecipe } from '../../../lib/recipes/queries';
import { describeFlag } from '../../../lib/recipes/review';
import { QuickActions } from '../quick-actions';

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

export default async function RecipePage({ params }: { params: Promise<{ id: string }> }) {
  const member = await requireRole(RECIPE_EDITOR_ROLES);
  const { id } = await params;
  const found = await getRecipe(id);
  if (!found) notFound();
  const { recipe, ingredients } = found;

  const source = sourceLabel(recipe.source_name, recipe.source_url);
  const groups = groupBySection(ingredients);

  return (
    <>
      <SiteHeader role={member.role} />
      <Page
        title={recipe.title}
        action={
          <Link href={`/recipes/${recipe.id}/edit`} className="btn btn-primary">
            Edit
          </Link>
        }
      >
        <p>
          <Link href="/recipes" className="link-block">
            All recipes
          </Link>
        </p>

        <div className="pill-row detail-pills">
          <StatusPill status={recipe.status} />
          <RolePill role={recipe.role} />
          <span className="hint">{formatRating(recipe.rating)}</span>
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
          {recipe.servings !== null ? (
            <div>
              <dt>Servings</dt>
              <dd>{recipe.servings}</dd>
            </div>
          ) : null}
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

        <QuickActions recipeId={recipe.id} status={recipe.status} rating={recipe.rating} />

        <section aria-labelledby="ingredients-heading">
          <h2 id="ingredients-heading">Ingredients</h2>
          {groups.length === 0 ? <p className="hint">No ingredients yet.</p> : null}
          {groups.length > 0 ? (
            <Card>
              {groups.map((group, index) => (
                <div key={`${group.section ?? 'none'}-${index}`}>
                  {group.section ? <h3 className="section-name">{group.section}</h3> : null}
                  <ul className="ingredients">
                    {group.lines.map((line) => {
                      const flag = describeFlag(line);
                      return (
                        <li key={line.id}>
                          {line.original_text}
                          {flag ? (
                            <p className="flag">
                              Check: {flag}.{' '}
                              <Link href={`/attention?recipe=${recipe.id}#recipe-${recipe.id}`}>
                                Fix in needs attention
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

        <section aria-labelledby="steps-heading">
          <h2 id="steps-heading">Steps</h2>
          {recipe.steps.length === 0 ? <p className="hint">No steps yet.</p> : null}
          {/* role="list" keeps the list semantics that some screen readers drop
              when the numbers are drawn by CSS. */}
          <ol className="steps" role="list">
            {recipe.steps.map((step, index) => (
              <li key={index}>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </section>

        {recipe.notes ? (
          <section aria-labelledby="notes-heading">
            <h2 id="notes-heading">Notes</h2>
            <p className="notes">{recipe.notes}</p>
          </section>
        ) : null}
      </Page>
    </>
  );
}
