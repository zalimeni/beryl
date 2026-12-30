import { prerender } from 'react-dom/static';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseFilters } from '../../../lib/recipes/filters';
import type { RecipeListItem } from '../../../lib/recipes/queries';

// The data layer and the server action are mocked. Markup tests never run them.
const data = vi.hoisted(() => ({
  density: 'roomy' as 'roomy' | 'compact',
  items: [] as unknown[],
}));
vi.mock('./actions', () => ({ changeSelectedAction: vi.fn() }));
vi.mock('../../../lib/appearance/server', () => ({
  getAppearance: async () => ({ theme: 'system', density: data.density }),
}));
vi.mock('../../../lib/recipes/db', () => ({ createRecipesClient: async () => ({}) }));
vi.mock('../../../lib/recipes/queries', () => ({
  listRecipes: async () => ({ items: data.items, hasMore: false }),
  loadTagsInUse: async () => ['bad title'],
}));
vi.mock('../../../lib/recipes/images/storage', () => ({
  signRecipeImages: async (_client: unknown, recipes: ReadonlyArray<{ id: string }>) =>
    new Map(recipes.map((recipe) => [recipe.id, `https://files.invalid/${recipe.id}.webp`])),
}));

import { RecipeResults, reviewNote } from './recipe-results';

function recipe(n: number, overrides: Partial<RecipeListItem> = {}): RecipeListItem {
  return {
    id: `00000000-0000-4000-8000-00000000000${n}`,
    title: `Recipe ${n}`,
    status: 'keep',
    role: 'quick',
    active_minutes: 20,
    unattended_minutes: null,
    image_path: `r/${n}.webp`,
    needs_review: n === 2,
    unmatched_only: false,
    missing_ingredients: false,
    missing_steps: false,
    ...overrides,
  } as RecipeListItem;
}

async function render(density: 'roomy' | 'compact', select: boolean): Promise<string> {
  data.density = density;
  data.items = [recipe(1), recipe(2), recipe(3)];
  const filters = parseFilters(select ? { select: '1' } : {});
  const { prelude } = await prerender(await RecipeResults({ filters }));
  return await new Response(prelude).text();
}

/**
 * The markup with the parts that select mode is allowed to change taken out:
 * the Select and Done button, the tick boxes' state, the form's name, the
 * title's link or label, and the bulk bar. What is left must be the same in both modes.
 */
function withoutControls(markup: string): string {
  return markup
    .replace(/<script>.*$/s, '')
    .replace(/<p class="select-toggle">.*?<\/p>/, '')
    .replace(/<div class="bulk-bar">.*<\/form>/s, '</form>')
    .replace(/ aria-label="Change selected recipes"/g, '')
    .replace(/ data-select=""/g, '')
    .replace(/ disabled=""/g, '')
    .replace(/ tabindex="-1"/g, '')
    .replace(/<(a|label) [^>]*?class="([^"]*)"[^>]*>(.*?)<\/\1>/g, '<title class="$2">$3</title>');
}

const DENSITIES = ['roomy', 'compact'] as const;

describe('RecipeResults select mode', () => {
  beforeEach(() => {
    data.items = [];
  });

  it.each(DENSITIES)(
    'draws the same %s list in both modes, apart from the controls',
    async (density) => {
      const [browse, select] = await Promise.all([render(density, false), render(density, true)]);
      expect(withoutControls(select)).toBe(withoutControls(browse));
    },
  );

  it.each(DENSITIES)('keeps every row, in order, in %s select mode', async (density) => {
    for (const select of [false, true]) {
      const markup = await render(density, select);
      const titles = [...markup.matchAll(/>(Recipe \d)<\/(?:a|label)>/g)].map((m) => m[1]);
      expect(titles).toEqual(['Recipe 1', 'Recipe 2', 'Recipe 3']);
    }
  });

  it.each([
    ['roomy', true, 3],
    ['roomy', false, 3],
    ['compact', true, 0],
    ['compact', false, 0],
  ] as const)('%s, select %s: %i pictures', async (density, select, pictures) => {
    const markup = await render(density, select);
    expect(markup.match(/<img /g)?.length ?? 0).toBe(pictures);
  });

  it.each(DENSITIES)('%s browse mode: links, hidden disabled boxes, no bar', async (density) => {
    const markup = await render(density, false);
    expect(markup.match(/<a [^>]*href="\/recipes\/[^"]*"/g)).toHaveLength(3);
    expect(markup).not.toContain('<label');
    expect(markup.match(/<input type="checkbox"[^>]*disabled=""[^>]*tabindex="-1"/g)).toHaveLength(
      3,
    );
    expect(markup).not.toContain('data-select');
    expect(markup).not.toContain('bulk-bar');
    expect(markup).not.toContain('aria-label="Change status');
  });

  it.each(DENSITIES)('%s select mode: labels, live boxes, the bar', async (density) => {
    const markup = await render(density, true);
    expect(markup).not.toMatch(/<a [^>]*href="\/recipes\/[^"]*"[^>]*>Recipe/);
    expect(markup.match(/<label for="pick-[^"]*"[^>]*>Recipe \d<\/label>/g)).toHaveLength(3);
    const boxes = markup.match(/<input type="checkbox"[^>]*>/g) ?? [];
    expect(boxes).toHaveLength(3);
    for (const box of boxes) {
      expect(box).toContain('name="id"');
      expect(box).not.toContain('disabled');
    }
    expect(markup).toContain('data-select=""');
    expect(markup).toContain('class="bulk-bar"');
    expect(markup).toContain('aria-label="Change selected recipes"');
  });
});

describe('the review marker', () => {
  it.each([
    ['no flagged line', { needs_review: false, unmatched_only: false }, undefined],
    [
      'a line to check',
      { needs_review: true, unmatched_only: false },
      'Some ingredients need a check',
    ],
    ['only new wordings', { needs_review: true, unmatched_only: true }, 'New ingredients to match'],
    ['no ingredients', { needs_review: true, missing_ingredients: true }, 'No ingredients yet'],
    ['no method', { needs_review: true, missing_steps: true }, 'No method yet'],
    [
      'no method and a flagged line',
      { needs_review: true, missing_steps: true, unmatched_only: false },
      'No method yet',
    ],
    [
      'neither',
      { needs_review: true, missing_ingredients: true, missing_steps: true },
      'No ingredients or method yet',
    ],
  ])('%s', (_label, flags, note) => {
    expect(reviewNote(recipe(1, flags))).toBe(note);
  });

  it.each(DENSITIES)('shows the right text in %s rows', async (density) => {
    data.density = density;
    data.items = [
      recipe(1, { needs_review: true, unmatched_only: true }),
      recipe(2),
      recipe(3, { needs_review: false }),
    ];
    const { prelude } = await prerender(await RecipeResults({ filters: parseFilters({}) }));
    const markup = await new Response(prelude).text();
    expect(markup).toContain('New ingredients to match');
    expect(markup).toContain('Some ingredients need a check');
    expect(markup.match(/need a check/g)).toHaveLength(1);
  });
});

describe('the empty list', () => {
  it.each([
    ['no filters', {}, 'No recipes in the book yet.'],
    ['a search with no match', { q: 'zzz' }, 'No recipes match these filters.'],
  ])('with %s, shows the right note and an add link', async (_label, params, note) => {
    data.items = [];
    const { prelude } = await prerender(await RecipeResults({ filters: parseFilters(params) }));
    const markup = await new Response(prelude).text();
    expect(markup).toContain(note);
    expect(markup).toContain('href="/recipes/new"');
    expect(markup).not.toContain('Select');
  });
});

describe('the select bar', () => {
  it('offers Keep, To try, and a tag panel with the tags in use', async () => {
    const markup = await render('compact', true);
    const bar = markup.slice(markup.indexOf('<div class="bulk-bar">'));
    // Enter presses the first submit button, which must be "add the tag".
    expect(bar.match(/<button type="submit"[^>]*>/)?.[0]).toContain('name="tagAction"');
    expect(bar).toContain('<summary class="btn btn-secondary">Tag</summary>');
    expect(bar).toContain('<label for="bulk-tag">Tag name</label>');
    expect(bar).toContain('<option value="bad title">');
    expect(bar).toContain('Add tag');
    expect(bar).toContain('Remove tag');
    expect(bar).not.toContain('Retire');
  });
});

describe('an empty list', () => {
  async function renderEmpty(select: boolean): Promise<string> {
    data.items = [];
    const filters = parseFilters({ tag: 'bad title', ...(select ? { select: '1' } : {}) });
    const { prelude } = await prerender(await RecipeResults({ filters }));
    return await new Response(prelude).text();
  }

  // Removing a tag from every recipe in a list filtered by it lands here. The
  // form holds the result line, so it must not be replaced.
  it('keeps the form, the bar, and Done in select mode', async () => {
    const markup = await renderEmpty(true);
    const form = markup.slice(markup.indexOf('<form'), markup.indexOf('</form>'));
    expect(form).toContain('No recipes match these filters.');
    expect(form).toContain('class="bulk-bar"');
    expect(markup).toContain('>Done</a>');
  });

  it('is only the note outside select mode', async () => {
    const markup = await renderEmpty(false);
    expect(markup).toContain('No recipes match these filters.');
    expect(markup).not.toContain('<form');
    expect(markup).not.toContain('select-toggle');
  });
});
