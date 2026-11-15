import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { SiteHeader } from '../../../components/site-header';
import { requireRole } from '../../../lib/auth/session';
import { RECIPE_EDITOR_ROLES } from '../../../lib/recipes/access';
import { formatRating, formatTimes, sourceLabel } from '../../../lib/recipes/format';
import { groupBySection } from '../../../lib/recipes/ingredients-text';
import { ROLE_LABELS, STATUS_LABELS } from '../../../lib/recipes/options';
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

/** Safe to link: the editor only saves http and https addresses. */
function isWebAddress(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

export default async function RecipePage({ params }: { params: Promise<{ id: string }> }) {
  const member = await requireRole(RECIPE_EDITOR_ROLES);
  const { id } = await params;
  const found = await getRecipe(id);
  if (!found) notFound();
  const { recipe, ingredients } = found;

  const times = formatTimes(recipe.active_minutes, recipe.unattended_minutes);
  const source = sourceLabel(recipe.source_name, recipe.source_url);
  const groups = groupBySection(ingredients);

  return (
    <>
      <SiteHeader role={member.role} />
      <main className="page recipes-page">
        <p>
          <Link href="/recipes">All recipes</Link>
        </p>
        <div className="page-heading">
          <h1>{recipe.title}</h1>
          <Link href={`/recipes/${recipe.id}/edit`} className="button">
            Edit
          </Link>
        </div>

        <p className="meta">
          <span className={`badge status-${recipe.status}`}>{STATUS_LABELS[recipe.status]}</span>
          <span>{ROLE_LABELS[recipe.role]}</span>
          <span>{formatRating(recipe.rating)}</span>
        </p>

        <dl className="facts">
          {times ? (
            <div>
              <dt>Time</dt>
              <dd>{times}</dd>
            </div>
          ) : null}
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
                        <small className="flag">
                          Check: {flag}.{' '}
                          <Link href={`/attention?recipe=${recipe.id}#recipe-${recipe.id}`}>
                            Fix in needs attention
                          </Link>
                        </small>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </section>

        <section aria-labelledby="steps-heading">
          <h2 id="steps-heading">Steps</h2>
          {recipe.steps.length === 0 ? <p className="hint">No steps yet.</p> : null}
          <ol className="steps">
            {recipe.steps.map((step, index) => (
              <li key={index}>{step}</li>
            ))}
          </ol>
        </section>

        {recipe.notes ? (
          <section aria-labelledby="notes-heading">
            <h2 id="notes-heading">Notes</h2>
            <p className="notes">{recipe.notes}</p>
          </section>
        ) : null}
      </main>
    </>
  );
}
