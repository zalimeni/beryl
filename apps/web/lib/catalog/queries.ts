import 'server-only';
import { createRecipesClient } from '../recipes/db';
import type { CatalogItem, Usage } from './list';

/** The most rows one request returns. A longer table is read in ranges. */
const RANGE = 1000;

/** Recipes shown under one entry. The count above them is the real one. */
export const RECIPES_SHOWN = 8;

export interface RecipeLink {
  id: string;
  title: string;
}

type Fetch<T> = (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>;

/** Every row of a query, read in ranges so the API row limit never cuts it short. */
async function fetchAll<T>(what: string, fetch: Fetch<T>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += RANGE) {
    const { data, error } = await fetch(from, from + RANGE - 1);
    if (error) throw new Error(`load catalog: ${what}`, { cause: error });
    rows.push(...(data ?? []));
    if ((data ?? []).length < RANGE) return rows;
  }
}

/**
 * The whole catalog with its other wordings and what uses each entry. About
 * five hundred entries, so one read; search and paging happen in code.
 */
export async function loadCatalog(): Promise<CatalogItem[]> {
  const supabase = await createRecipesClient();
  const [entries, aliases, usage] = await Promise.all([
    fetchAll('entries', (from, to) =>
      supabase.from('canonical_ingredients').select('id, name').order('id').range(from, to),
    ),
    fetchAll('wordings', (from, to) =>
      supabase
        .from('ingredient_aliases')
        .select('canonical_ingredient_id, alias')
        .order('id')
        .range(from, to),
    ),
    fetchAll('usage', (from, to) =>
      supabase.from('catalog_usage').select('*').order('ingredient_id').range(from, to),
    ),
  ]);

  const wordings = new Map<string, string[]>();
  for (const row of aliases) {
    const list = wordings.get(row.canonical_ingredient_id) ?? [];
    list.push(row.alias);
    wordings.set(row.canonical_ingredient_id, list);
  }
  const uses = new Map<string, Usage>();
  for (const row of usage) {
    if (row.ingredient_id === null) continue;
    uses.set(row.ingredient_id, {
      recipeLines: row.recipe_lines ?? 0,
      recipes: row.recipes ?? 0,
      aliases: row.aliases ?? 0,
      preferences: row.preferences ?? 0,
      queueRows: row.queue_rows ?? 0,
      purchases: row.purchases ?? 0,
      unused: row.unused === true,
    });
  }
  return entries.map((entry) => ({
    id: entry.id,
    name: entry.name,
    aliases: (wordings.get(entry.id) ?? []).sort(),
    // A row the view lacks is treated as used, so nothing offers a delete by mistake.
    usage: uses.get(entry.id) ?? {
      recipeLines: 0,
      recipes: 0,
      aliases: 0,
      preferences: 0,
      queueRows: 0,
      purchases: 0,
      unused: false,
    },
  }));
}

/** The recipes that use each of these entries, by title, up to `RECIPES_SHOWN` each. */
export async function loadRecipeLinks(ids: readonly string[]): Promise<Map<string, RecipeLink[]>> {
  const links = new Map<string, RecipeLink[]>();
  if (ids.length === 0) return links;
  const supabase = await createRecipesClient();
  // Read in ranges, so a common ingredient's lines never push out another entry's.
  const data = await fetchAll('recipes', (from, to) =>
    supabase
      .from('recipe_ingredients')
      .select('canonical_ingredient_id, recipes(id, title)')
      .in('canonical_ingredient_id', [...ids])
      .order('recipe_id')
      .order('position')
      .range(from, to),
  );
  for (const row of data) {
    const recipe = row.recipes;
    if (row.canonical_ingredient_id === null || recipe === null) continue;
    const list = links.get(row.canonical_ingredient_id) ?? [];
    if (!list.some((link) => link.id === recipe.id))
      list.push({ id: recipe.id, title: recipe.title });
    links.set(row.canonical_ingredient_id, list);
  }
  for (const list of links.values()) {
    list.sort((a, b) => a.title.localeCompare(b.title, 'en'));
    list.length = Math.min(list.length, RECIPES_SHOWN);
  }
  return links;
}
