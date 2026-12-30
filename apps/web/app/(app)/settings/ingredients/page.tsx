import type { Metadata } from 'next';
import Form from 'next/form';
import Link from 'next/link';
import { Card } from '../../../../components/ui/card';
import { Page } from '../../../../components/ui/page';
import { SubmitButton } from '../../../../components/submit-button';
import { requireRole } from '../../../../lib/auth/session';
import { parseNotice, type Notice } from '../../../../lib/catalog/ids';
import {
  buildPage,
  keptReasons,
  parseQuery,
  queryString,
  type CatalogItem,
  type CatalogQuery,
} from '../../../../lib/catalog/list';
import { loadCatalog, loadRecipeLinks, type RecipeLink } from '../../../../lib/catalog/queries';
import { RECIPE_EDITOR_ROLES } from '../../../../lib/recipes/access';
import '../settings.css';
import './ingredients.css';
import { deleteEntryAction } from './actions';
export const unstable_dynamicStaleTime = 0;

export const metadata: Metadata = { title: 'Ingredients · Beryl' };
export const dynamic = 'force-dynamic';

const PATH = '/settings/ingredients';

type Params = Record<string, string | string[] | undefined>;
const first = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value;

const NOTICE_TEXT: Record<Notice, { text: string; error: boolean }> = {
  deleted: { text: 'Deleted.', error: false },
  'in-use': {
    text: 'Not deleted. Something uses that ingredient now. Look again and try another.',
    error: true,
  },
  gone: { text: 'That ingredient was already gone.', error: true },
  'not-allowed': { text: 'You do not have permission to delete ingredients.', error: true },
  failed: {
    text: 'The delete did not go through, and nothing was removed. Try again.',
    error: true,
  },
};

export default async function IngredientsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const [, params] = await Promise.all([requireRole(RECIPE_EDITOR_ROLES), searchParams]);
  const query = parseQuery(params);
  const notice = parseNotice(first(params.notice));
  const confirmId = first(params.confirm);

  const catalog = await loadCatalog();
  const page = buildPage(catalog, query);
  const links = await loadRecipeLinks(page.items.map((item) => item.id));
  const current = { ...query, page: page.page };

  return (
    <Page back={{ href: '/settings', label: 'Settings' }}>
      <p>
        Every ingredient Beryl knows, with the other ways a recipe may word it. Search to find a
        stray one. An ingredient that nothing uses can be deleted. One that is in use shows the
        recipes that use it.
      </p>
      {notice !== null ? (
        <p
          className={NOTICE_TEXT[notice].error ? 'error' : 'success'}
          role={NOTICE_TEXT[notice].error ? 'alert' : 'status'}
        >
          {NOTICE_TEXT[notice].text}
        </p>
      ) : null}
      <Card>
        <SearchForm query={query} />
      </Card>
      <p role="status" className="hint">
        {page.total === 0
          ? 'No ingredients match.'
          : `${page.total} ${page.total === 1 ? 'ingredient' : 'ingredients'}, page ${page.page} of ${page.pages}.`}
      </p>
      <ul className="settings-list">
        {page.items.map((item) => (
          <Entry
            key={item.id}
            item={item}
            recipes={links.get(item.id) ?? []}
            query={current}
            confirming={item.id === confirmId}
          />
        ))}
      </ul>
      <Pager query={current} pages={page.pages} />
    </Page>
  );
}

function SearchForm({ query }: { query: CatalogQuery }) {
  return (
    <Form action={PATH} className="form" role="search">
      <div className="field">
        <label htmlFor="q">Search names and other wordings</label>
        <input id="q" name="q" type="search" defaultValue={query.q} autoComplete="off" />
      </div>
      <label className="check">
        <input type="checkbox" name="unused" value="1" defaultChecked={query.noRecipe} /> Used by no
        recipe
      </label>
      <div className="form-actions">
        <button type="submit" className="btn btn-primary">
          Search
        </button>
        {query.q !== '' || query.noRecipe ? (
          <Link href={PATH} className="link-block">
            Clear search
          </Link>
        ) : null}
      </div>
    </Form>
  );
}

function Entry({
  item,
  recipes,
  query,
  confirming,
}: {
  item: CatalogItem;
  recipes: RecipeLink[];
  query: CatalogQuery;
  confirming: boolean;
}) {
  const { usage } = item;
  const more = usage.recipes - recipes.length;
  const reasons = keptReasons(usage);
  const withConfirm = `${queryString(query)}${queryString(query) === '' ? '?' : '&'}confirm=${item.id}`;
  return (
    <li className="card settings-item">
      <h3>{item.name}</h3>
      {item.aliases.length > 0 ? (
        <p className="hint">Also written as {item.aliases.join(', ')}.</p>
      ) : null}
      {usage.recipes > 0 ? (
        <div>
          <p>
            Used in {usage.recipes} {usage.recipes === 1 ? 'recipe' : 'recipes'}:
          </p>
          <ul className="catalog-recipes">
            {recipes.map((recipe) => (
              <li key={recipe.id}>
                <Link href={`/recipes/${recipe.id}`}>{recipe.title}</Link>
              </li>
            ))}
            {more > 0 ? <li>and {more} more</li> : null}
          </ul>
        </div>
      ) : (
        <p>Not used by any recipe.</p>
      )}
      {usage.unused ? (
        confirming ? (
          <Confirm item={item} query={query} />
        ) : (
          <div className="item-actions">
            <Link href={withConfirm} className="btn btn-secondary">
              Delete
            </Link>
          </div>
        )
      ) : reasons.length > 0 ? (
        <p className="hint">Kept, because it {reasons.join(' and it ')}.</p>
      ) : null}
    </li>
  );
}

/** The confirm step. The database refuses again if the entry has become used. */
function Confirm({ item, query }: { item: CatalogItem; query: CatalogQuery }) {
  return (
    <Form action={deleteEntryAction} className="form">
      <input type="hidden" name="id" value={item.id} />
      <input type="hidden" name="q" value={query.q} />
      {query.noRecipe ? <input type="hidden" name="unused" value="1" /> : null}
      <input type="hidden" name="page" value={query.page} />
      <p>Delete {item.name} from the catalog? Nothing uses it. This cannot be undone.</p>
      <div className="item-actions">
        <SubmitButton className="btn btn-danger" pendingLabel="Deleting">
          Delete
        </SubmitButton>
        <Link href={`${PATH}${queryString(query)}`} className="link-block">
          Cancel
        </Link>
      </div>
    </Form>
  );
}

function Pager({ query, pages }: { query: CatalogQuery; pages: number }) {
  if (pages <= 1) return null;
  return (
    <nav aria-label="Pages" className="item-actions">
      {query.page > 1 ? (
        <Link href={`${PATH}${queryString(query, { page: query.page - 1 })}`}>Previous page</Link>
      ) : null}
      {query.page < pages ? (
        <Link href={`${PATH}${queryString(query, { page: query.page + 1 })}`}>Next page</Link>
      ) : null}
    </nav>
  );
}
