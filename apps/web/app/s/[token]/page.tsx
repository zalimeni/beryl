import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { PageIntro } from '../../../components/page-intro';
import { Card } from '../../../components/ui/card';
import { Page } from '../../../components/ui/page';
import { clientIp } from '../../../lib/sharing/client-ip';
import { loadSharedRecipe } from '../../../lib/sharing/queries';
import {
  groupSharedIngredients,
  sharedSource,
  sharedSummary,
} from '../../../lib/sharing/shared-recipe';
import { SHARE_LINES } from '../../../lib/voice/phrases';
import { SharedBar } from './shared-bar';

// Never prerendered and never cached: a stopped link must stop at once.
export const dynamic = 'force-dynamic';

// One fixed title for every visitor, so a missing link and a found one look
// alike. The recipe name is in the page, not the tab.
export const metadata: Metadata = {
  title: 'A recipe · Beryl',
  robots: { index: false, follow: false, nocache: true },
  referrer: 'no-referrer',
};

/**
 * A recipe shared by link (#282). It is public: the visitor has no sign-in,
 * and the page never reads the visitor's session. It shows the recipe as it
 * is now, with its notes. It shows no status, review state, cook history,
 * or member names. All recipe text is untrusted and is drawn as plain text.
 * See docs/sharing.md.
 */
export default async function SharedRecipePage({ params }: { params: Promise<{ token: string }> }) {
  const [{ token }, requestHeaders] = await Promise.all([params, headers()]);
  const recipe = await loadSharedRecipe(token, clientIp(requestHeaders));
  if (!recipe) notFound();

  const summary = sharedSummary(recipe);
  const source = sharedSource(recipe);
  const groups = groupSharedIngredients(recipe.ingredients);

  return (
    <>
      <SharedBar />
      <Page title={recipe.title}>
        <PageIntro pose="sheet">{SHARE_LINES[0]}</PageIntro>
        {summary ? <p className="share-summary">{summary}</p> : null}

        {groups.length > 0 ? (
          <section aria-labelledby="share-ingredients">
            <h2 id="share-ingredients">Ingredients</h2>
            <Card>
              {groups.map((group, index) => (
                <div key={`${group.section ?? 'none'}-${index}`}>
                  {group.section ? <h3 className="section-name">{group.section}</h3> : null}
                  <ul className="share-list share-plain">
                    {group.lines.map((line, lineIndex) => (
                      <li key={lineIndex}>{line}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </Card>
          </section>
        ) : null}

        {recipe.steps.length > 0 ? (
          <section aria-labelledby="share-steps">
            <h2 id="share-steps">Steps</h2>
            <ol className="share-list">
              {recipe.steps.map((step, index) => (
                <li key={index}>{step}</li>
              ))}
            </ol>
          </section>
        ) : null}

        {recipe.notes ? (
          <section aria-labelledby="share-notes">
            <h2 id="share-notes">Notes</h2>
            <p className="share-notes">{recipe.notes}</p>
          </section>
        ) : null}

        {recipe.tags.length > 0 ? (
          <ul className="pill-row tag-list" role="list" aria-label="Tags">
            {recipe.tags.map((tag) => (
              <li key={tag}>
                <span className="pill pill-plain tag-pill">{tag}</span>
              </li>
            ))}
          </ul>
        ) : null}

        {source ? (
          <p>
            Source:{' '}
            {source.href ? (
              <a href={source.href} rel="noopener noreferrer nofollow" referrerPolicy="no-referrer">
                {source.label}
              </a>
            ) : (
              source.label
            )}
          </p>
        ) : null}
      </Page>
    </>
  );
}
