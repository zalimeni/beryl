import 'server-only';
import { cache } from 'react';
import type { CatalogEntry } from '@beryl/core';
import type {
  CanonicalIngredientWithAliases,
  RecipeIngredientRow,
  RecipeRow,
} from '../supabase/types/recipes';
import { createRecipesClient } from './db';
import { escapeLikePattern, rolesFor, statusesFor, type RecipeFilters } from './filters';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True for a well-formed UUID. Checked before a query so a bad id is a 404, not an error. */
export function isUuid(value: string): boolean {
  return UUID.test(value);
}

export type RecipeListItem = Pick<
  RecipeRow,
  'id' | 'title' | 'status' | 'role' | 'rating' | 'active_minutes' | 'unattended_minutes'
> & {
  /** True when any ingredient line of the recipe is flagged. */
  needs_review: boolean;
};

export interface RecipeList {
  items: RecipeListItem[];
  /** True when more recipes match than `items` holds. */
  hasMore: boolean;
}

const LIST_COLUMNS = 'id, title, status, role, rating, active_minutes, unattended_minutes';

/** List recipes, newest updated first. Fetches one extra row to know if more remain. */
export async function listRecipes(filters: RecipeFilters): Promise<RecipeList> {
  const supabase = await createRecipesClient();
  let query = supabase.from('recipes').select(LIST_COLUMNS);

  const statuses = statusesFor(filters.status);
  if (statuses !== null) query = query.in('status', statuses);
  if (filters.role !== null) query = query.in('role', rolesFor(filters.role));
  if (filters.maxActive !== null) query = query.lte('active_minutes', filters.maxActive);
  if (filters.q !== '') query = query.ilike('title', `%${escapeLikePattern(filters.q)}%`);

  const { data, error } = await query
    .order('updated_at', { ascending: false })
    .order('id')
    .limit(filters.limit + 1)
    .overrideTypes<Omit<RecipeListItem, 'needs_review'>[], { merge: false }>();
  if (error) throw new Error('list recipes', { cause: error });

  const hasMore = data.length > filters.limit;
  const rows = data.slice(0, filters.limit);
  const flagged = await recipeIdsNeedingReview(rows.map((row) => row.id));
  return {
    items: rows.map((row) => ({ ...row, needs_review: flagged.has(row.id) })),
    hasMore,
  };
}

async function recipeIdsNeedingReview(recipeIds: readonly string[]): Promise<Set<string>> {
  if (recipeIds.length === 0) return new Set();
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('recipe_ingredients')
    .select('recipe_id')
    .eq('needs_review', true)
    .in('recipe_id', [...recipeIds])
    .overrideTypes<{ recipe_id: string }[], { merge: false }>();
  if (error) throw new Error('load flagged ingredient lines', { cause: error });
  return new Set(data.map((row) => row.recipe_id));
}

export interface RecipeWithIngredients {
  recipe: RecipeRow;
  ingredients: RecipeIngredientRow[];
}

/**
 * Load one recipe and its ingredient lines. Returns null when the id is
 * malformed, the recipe does not exist, or row-level security hides it.
 * Cached for one request, so a page and its metadata share one load.
 */
export const getRecipe = cache(async (id: string): Promise<RecipeWithIngredients | null> => {
  if (!isUuid(id)) return null;
  const supabase = await createRecipesClient();

  // The recipe and its lines depend only on the id, so load both together.
  // A recipe that does not exist (or that RLS hides) has no lines to show
  // either, so the second result is dropped in that case.
  const [recipeResult, linesResult] = await Promise.all([
    supabase.from('recipes').select('*').eq('id', id).maybeSingle<RecipeRow>(),
    supabase
      .from('recipe_ingredients')
      .select(
        'id, recipe_id, position, section, original_text, quantity, quantity_max, unit, canonical_ingredient_id, note, needs_review, canonical_ingredients(name)',
      )
      .eq('recipe_id', id)
      .order('position')
      .overrideTypes<
        (Omit<RecipeIngredientRow, 'canonical_name'> & {
          canonical_ingredients: { name: string } | null;
        })[],
        { merge: false }
      >(),
  ]);
  const { data: recipe, error } = recipeResult;
  if (error) throw new Error(`load recipe ${id}`, { cause: error });
  if (!recipe) return null;
  const { data: ingredients, error: linesError } = linesResult;
  if (linesError) throw new Error(`load ingredients of recipe ${id}`, { cause: linesError });

  return {
    recipe,
    ingredients: ingredients.map(({ canonical_ingredients, ...line }) => ({
      ...line,
      canonical_name: canonical_ingredients?.name ?? null,
    })),
  };
});

// PostgREST returns at most 1000 rows per request by default.
const CATALOG_PAGE = 1000;

/**
 * Load the canonical ingredient catalog (names plus aliases) for matching.
 * Call it once per save, then build the index once.
 */
export async function loadCatalog(): Promise<CatalogEntry[]> {
  const supabase = await createRecipesClient();
  const entries: CatalogEntry[] = [];
  for (let from = 0; ; from += CATALOG_PAGE) {
    const { data, error } = await supabase
      .from('canonical_ingredients')
      .select('id, name, ingredient_aliases(alias)')
      .order('name')
      .order('id')
      .range(from, from + CATALOG_PAGE - 1)
      .overrideTypes<CanonicalIngredientWithAliases[], { merge: false }>();
    if (error) throw new Error('load ingredient catalog', { cause: error });
    for (const row of data) {
      entries.push({
        id: row.id,
        name: row.name,
        aliases: row.ingredient_aliases.map((alias) => alias.alias),
      });
    }
    if (data.length < CATALOG_PAGE) return entries;
  }
}
