import 'server-only';
import { BASKET_LIMIT, type BasketEntry } from '@beryl/core';
import { createGroceriesClient } from './db';

/**
 * The household's grocery basket (#390): recipes added to groceries and not
 * yet sent, each with its batch. Members read and write under RLS, so both
 * phones see the same basket. Every function throws on a database error,
 * with the database error as `cause`.
 */

/** The basket in the order the recipes were added. */
export async function loadBasket(): Promise<BasketEntry[]> {
  const supabase = await createGroceriesClient();
  const { data, error } = await supabase
    .from('grocery_basket')
    .select('recipe_id, batch')
    .order('added_at')
    .order('id')
    .limit(BASKET_LIMIT);
  if (error) throw new Error('load basket', { cause: error });
  return (data ?? []).map((row) => ({ recipeId: row.recipe_id, batch: Number(row.batch) }));
}

/** How many recipes wait in the basket. */
export async function countBasket(): Promise<number> {
  const supabase = await createGroceriesClient();
  const { count, error } = await supabase
    .from('grocery_basket')
    .select('id', { count: 'exact', head: true });
  if (error) throw new Error('count basket', { cause: error });
  return count ?? 0;
}

export type AddResult =
  | { ok: true; /** Recipes in the basket after the add. */ total: number }
  | { ok: false; reason: 'full' | 'not-found' };

/**
 * Put recipes in the basket. A recipe already there keeps its place and
 * takes the new batch, so adding the same recipe twice never counts it twice.
 * Refuses when the basket would hold more than the review takes.
 */
export async function addToBasket(entries: readonly BasketEntry[]): Promise<AddResult> {
  const supabase = await createGroceriesClient();
  const current = await loadBasket();
  const held = new Set(current.map((e) => e.recipeId));
  const total = held.size + entries.filter((e) => !held.has(e.recipeId)).length;
  if (total > BASKET_LIMIT) return { ok: false, reason: 'full' };

  const { error } = await supabase.from('grocery_basket').upsert(
    entries.map((e) => ({ recipe_id: e.recipeId, batch: e.batch })),
    { onConflict: 'recipe_id' },
  );
  if (error) {
    // A recipe that is gone (deleted since the page loaded).
    if (error.code === '23503') return { ok: false, reason: 'not-found' };
    throw new Error('add to basket', { cause: error });
  }
  return { ok: true, total };
}

/** Take one recipe out of the basket. */
export async function removeFromBasket(recipeId: string): Promise<void> {
  const supabase = await createGroceriesClient();
  const { error } = await supabase.from('grocery_basket').delete().eq('recipe_id', recipeId);
  if (error) throw new Error('remove from basket', { cause: error });
}

/**
 * Take the recipes whose lines were just sent out of the basket. Only these
 * recipes: one that another phone added while the send ran stays.
 */
export async function clearBasket(recipeIds: readonly string[]): Promise<void> {
  if (recipeIds.length === 0) return;
  const supabase = await createGroceriesClient();
  const { error } = await supabase
    .from('grocery_basket')
    .delete()
    .in('recipe_id', [...recipeIds]);
  if (error) throw new Error('clear basket', { cause: error });
}
