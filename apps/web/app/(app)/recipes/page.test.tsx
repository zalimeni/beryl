import { prerender } from 'react-dom/static';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Everything the page reads is mocked. The test is about which parts it draws.
const data = vi.hoisted(() => ({ items: [] as unknown[] }));
vi.mock('server-only', () => ({}));
vi.mock('./actions', () => ({ changeSelectedAction: vi.fn() }));
vi.mock('../../../lib/appearance/server', () => ({ getAppearance: async () => ({}) }));
vi.mock('../../../lib/recipes/db', () => ({ createRecipesClient: async () => ({}) }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('../../../lib/auth/session', () => ({ requireRole: async () => undefined }));
vi.mock('../../../lib/recipes/queries', () => ({
  listRecipes: async () => ({ items: data.items, hasMore: false }),
}));
vi.mock('../../../lib/voice/intros', () => ({ pickIntro: () => 'Intro' }));
vi.mock('../../../components/page-intro', () => ({ PageIntro: () => null }));
vi.mock('../../../components/recipe-search-form', () => ({
  RecipeSearchForm: () => <form data-testid="search-form" />,
}));
vi.mock('./recipe-tabs', () => ({ RecipeTabs: () => null }));
vi.mock('./to-fix-count', () => ({ ToFixCount: () => null }));
vi.mock('./clear-deleted-draft', () => ({ ClearDeletedDraft: () => null }));
vi.mock('./recipe-results', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./recipe-results')>()),
  // The results load their own data, and the empty panel is drawn by the page here.
  RecipeResults: () => <p data-testid="results">Results</p>,
}));

import RecipesPage from './page';

async function render(params: Record<string, string>): Promise<string> {
  const { prelude } = await prerender(await RecipesPage({ searchParams: Promise.resolve(params) }));
  return await new Response(prelude).text();
}

describe('the recipes page with no recipes at all', () => {
  beforeEach(() => {
    data.items = [];
  });

  it.each([
    ['no search', {}],
    ['a search', { q: 'soup' }],
  ])('shows only the empty panel with %s', async (_label, params) => {
    const markup = await render(params);
    expect(markup).not.toContain('data-testid="search-form"');
    expect(markup).not.toContain('class="filters"');
    expect(markup).toContain('No recipes in the book yet.');
    expect(markup).toContain('href="/recipes/new"');
  });
});

describe('the recipes page when recipes exist', () => {
  beforeEach(() => {
    data.items = [{ id: 'one' }];
  });

  it('keeps the search form and the results, and not the empty panel', async () => {
    const markup = await render({ q: 'nomatch' });
    expect(markup).toContain('data-testid="search-form"');
    expect(markup).toContain('data-testid="results"');
    expect(markup).not.toContain('No recipes in the book yet.');
  });
});
