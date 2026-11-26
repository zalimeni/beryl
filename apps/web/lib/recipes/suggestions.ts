import 'server-only';
import {
  buildVocabulary,
  VISIBLE_RECIPES_OR,
  type SuggestionSource,
  type VocabularyEntry,
} from '@beryl/core';
import { createRecipesClient } from './db';
import { statusesFor } from './filters';

// PostgREST returns at most 1000 rows per request by default.
const PAGE = 1000;

/**
 * The words, tags, and courses that search can suggest, from the recipes the
 * list shows: not retired, and with ingredients or a method. It applies the
 * same `VISIBLE_RECIPES_OR` rule as the list, so a hidden recipe suggests
 * nothing. Ingredient words come from the canonical names of the recipe's
 * lines. It reads as the signed-in user, so row-level security applies. The
 * ranking is in `rankSuggestions`, and runs in the browser.
 */
export async function loadVocabulary(): Promise<VocabularyEntry[]> {
  const supabase = await createRecipesClient();
  const recipes = new Map<string, SuggestionSource & { ingredients: string[] }>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('recipe_list')
      .select('id, title, tags, courses')
      .or(VISIBLE_RECIPES_OR)
      .in('status', statusesFor('active') ?? [])
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error('load suggestion recipes', { cause: error });
    for (const row of data) {
      if (row.id === null) continue;
      recipes.set(row.id, {
        title: row.title ?? '',
        tags: row.tags ?? [],
        courses: row.courses ?? [],
        ingredients: [],
      });
    }
    if (data.length < PAGE) break;
  }
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('recipe_ingredients')
      .select('id, recipe_id, canonical_ingredients(name)')
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error('load suggestion ingredients', { cause: error });
    for (const line of data) {
      const name = line.canonical_ingredients?.name;
      if (name) recipes.get(line.recipe_id)?.ingredients.push(name);
    }
    if (data.length < PAGE) break;
  }
  return buildVocabulary([...recipes.values()]);
}
