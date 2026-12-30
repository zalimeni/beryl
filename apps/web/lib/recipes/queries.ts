import 'server-only';
import { cache } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { VISIBLE_RECIPES_OR, type CatalogEntry } from '@beryl/core';
import type { Database } from '../supabase/database.types';
import type { RecipeIngredientRow, RecipeRow } from './types';
import { createRecipesClient } from './db';
import {
  searchPatterns,
  statusesFor,
  tagArrayElement,
  timeLimit,
  type RecipeFilters,
} from './filters';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True for a well-formed UUID. Checked before a query so a bad id is a 404, not an error. */
export function isUuid(value: string): boolean {
  return UUID.test(value);
}

export type RecipeListItem = Pick<
  RecipeRow,
  'id' | 'title' | 'status' | 'role' | 'active_minutes' | 'unattended_minutes' | 'image_path'
> & {
  /** True when any ingredient line of the recipe is flagged. */
  needs_review: boolean;
  /** True when every flagged line is only a new wording (none needs a person to read it). */
  unmatched_only: boolean;
  /** True when the recipe has no ingredient line with text. */
  missing_ingredients: boolean;
  /** True when the recipe has no step with text. */
  missing_steps: boolean;
};

export interface RecipeList {
  items: RecipeListItem[];
  /** True when more recipes match than `items` holds. */
  hasMore: boolean;
}

const LIST_COLUMNS =
  'id, title, status, role, active_minutes, unattended_minutes, image_path, needs_review, unmatched_only, missing_ingredients, missing_steps';

// PostgREST returns at most 1000 rows per request by default.
const MAX_ROWS_PER_REQUEST = 1000;

/**
 * List recipes, by the chosen sort (title by default, or the date added), then by id, so the order is total and
 * a longer page starts with the shorter one. It reads the `recipe_list`
 * view, which carries the flagged-line marker and runs with the caller's
 * rights, so row-level security applies. A search matches the view's
 * `search_text`: titles, sources, notes, and ingredient lines. A tag filter
 * matches recipes whose `tags` contain it, and a course filter those whose
 * `courses` contain it. Every filter applies to every
 * request. Fetches one extra row to know if more remain. A page larger than the server's row cap is fetched in parts.
 */
export async function listRecipes(filters: RecipeFilters): Promise<RecipeList> {
  const supabase = await createRecipesClient();
  const wanted = filters.limit + 1;
  const rows: RecipeListItem[] = [];
  while (rows.length < wanted) {
    const from = rows.length;
    const to = Math.min(wanted, from + MAX_ROWS_PER_REQUEST) - 1;
    const query = listQuery(supabase, filters);
    // Every order ends with the id, so it is total.
    const ordered =
      filters.sort === 'title'
        ? query.order('title')
        : query.order('created_at', { ascending: filters.sort === 'oldest' });
    const { data, error } = await ordered
      .order('id')
      .range(from, to)
      // `recipe_list` is a view, so every generated column allows null. The
      // view keeps the not-null columns of `recipes`.
      .overrideTypes<RecipeListItem[], { merge: false }>();
    if (error) throw new Error('list recipes', { cause: error });
    rows.push(...data);
    if (data.length < to - from + 1) break;
  }

  return { items: rows.slice(0, filters.limit), hasMore: rows.length > filters.limit };
}

/** A query on `recipe_list` with the list's filters, not yet ordered or limited. */
function listQuery(supabase: SupabaseClient<Database>, filters: RecipeFilters) {
  // A recipe with neither ingredients nor method is left out (#401). To fix lists those.
  let query = supabase.from('recipe_list').select(LIST_COLUMNS).or(VISIBLE_RECIPES_OR);
  const statuses = statusesFor(filters.status);
  if (statuses !== null) query = query.in('status', statuses);
  // lt leaves out a recipe with no active time, since null is not less than anything.
  if (filters.time !== null) query = query.lt('active_minutes', timeLimit(filters.time));
  if (filters.source === 'hand') query = query.is('source_kind', null);
  else if (filters.source !== null) query = query.eq('source_kind', filters.source);
  if (filters.reviewed === 'no') query = query.is('reviewed_at', null);
  if (filters.reviewed === 'yes') query = query.not('reviewed_at', 'is', null);
  // One ilike per word, so every word must match. The builder sends each
  // pattern as a value, so commas and brackets in a search stay text.
  for (const pattern of searchPatterns(filters.q)) query = query.ilike('search_text', pattern);
  // tags @> {tag}. The element is quoted, so the tag is read as text.
  if (filters.tag !== null) query = query.contains('tags', [tagArrayElement(filters.tag)]);
  // courses @> {course}. The value is one of the fixed course names.
  if (filters.course !== null) query = query.contains('courses', [filters.course]);
  return query;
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
    supabase.from('recipes').select('*').eq('id', id).maybeSingle(),
    supabase
      .from('recipe_ingredients')
      .select(
        'id, recipe_id, position, section, original_text, quantity, quantity_max, unit, canonical_ingredient_id, note, needs_review, buy_as, canonical_ingredients(name)',
      )
      .eq('recipe_id', id)
      .order('position'),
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
      .range(from, from + CATALOG_PAGE - 1);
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

// PostgREST returns at most 1000 rows per request by default.
const TAG_PAGE = 1000;

/**
 * Every tag on any recipe, once each, in alphabetical order. The select bar
 * offers them. Read as the signed-in user.
 */
export async function loadTagsInUse(): Promise<string[]> {
  const supabase = await createRecipesClient();
  const found = new Set<string>();
  for (let from = 0; ; from += TAG_PAGE) {
    const { data, error } = await supabase
      .from('recipes')
      .select('tags')
      .not('tags', 'eq', '{}')
      .order('id')
      .range(from, from + TAG_PAGE - 1);
    if (error) throw new Error('load tags', { cause: error });
    for (const row of data) for (const tag of row.tags) found.add(tag);
    if (data.length < TAG_PAGE) break;
  }
  return [...found].sort((a, b) => a.localeCompare(b));
}
