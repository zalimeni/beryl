import { prerender } from 'react-dom/static';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseFilters } from '../../../lib/recipes/filters';
import type { RecipeListItem } from '../../../lib/recipes/queries';

// The data layer and the server action are mocked. Markup tests never run them.
const data = vi.hoisted(() => ({
  density: 'roomy' as 'roomy' | 'compact',
  items: [] as unknown[],
}));
vi.mock('./actions', () => ({ setStatusesAction: vi.fn() }));
vi.mock('../../../lib/appearance/server', () => ({
  getAppearance: async () => ({ theme: 'system', density: data.density }),
}));
vi.mock('../../../lib/recipes/db', () => ({ createRecipesClient: async () => ({}) }));
vi.mock('../../../lib/recipes/queries', () => ({
  listRecipes: async () => ({ items: data.items, hasMore: false }),
}));
vi.mock('../../../lib/recipes/images/storage', () => ({
  signRecipeImages: async (_client: unknown, recipes: ReadonlyArray<{ id: string }>) =>
    new Map(recipes.map((recipe) => [recipe.id, `https://files.invalid/${recipe.id}.webp`])),
}));

import { RecipeResults } from './recipe-results';

function recipe(n: number, overrides: Partial<RecipeListItem> = {}): RecipeListItem {
  return {
    id: `00000000-0000-4000-8000-00000000000${n}`,
    title: `Recipe ${n}`,
    status: 'keep',
    role: 'quick',
    rating: n === 1 ? 4 : null,
    active_minutes: 20,
    unattended_minutes: null,
    image_path: `r/${n}.webp`,
    needs_review: n === 2,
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
    .replace(/ aria-label="Change status of selected recipes"/g, '')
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
    expect(markup).toContain('aria-label="Change status of selected recipes"');
  });
});
