import 'server-only';
import { BASKET_LIMIT, type BasketEntry } from '@beryl/core';
import type { Json } from '../supabase/database.types';
import { createGroceriesClient } from './db';
import { describeSendError, type SendGroceryLine, type SendGroceryResult } from './send';

/**
 * The household's grocery basket (#390): recipes added to groceries and not
 * yet sent, each with its batch. Members read and write under RLS, so both
 * phones see the same basket. Every function throws on a database error,
 * with the database error as `cause`.
 */

/** A basket row: the recipe, its batch, and the row's id (to claim it on a send). */
export interface BasketRow extends BasketEntry {
  id: string;
}

/** The basket in the order the recipes were added. */
export async function loadBasket(): Promise<BasketRow[]> {
  const supabase = await createGroceriesClient();
  const { data, error } = await supabase
    .from('grocery_basket')
    .select('id, recipe_id, batch')
    .order('added_at')
    .order('id')
    .limit(BASKET_LIMIT);
  if (error) throw new Error('load basket', { cause: error });
  return (data ?? []).map((row) => ({
    id: row.id,
    recipeId: row.recipe_id,
    batch: Number(row.batch),
  }));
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
    if (error.code === 'P0001') return { ok: false, reason: 'full' };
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

/** The id and batch of a basket row as the page saw it. */
export interface BasketClaim {
  id: string;
  batch: number;
}

const PG_BASKET_CHANGED = 'P0001';

/**
 * Send lines and claim basket rows in one transaction
 * (`grocery_basket_send`). The rows are deleted and the lines queued
 * together, or neither happens. If another phone already sent a row, took
 * it out, or changed its batch, nothing is sent.
 */
export async function sendBasketLines(
  lines: readonly SendGroceryLine[],
  claims: readonly BasketClaim[],
): Promise<SendGroceryResult> {
  const supabase = await createGroceriesClient();
  const { data, error } = await supabase.rpc('grocery_basket_send', {
    p_lines: lines as unknown as Json,
    p_basket_ids: claims.map((c) => c.id),
    p_basket_batches: claims.map((c) => c.batch),
  });
  if (error) {
    if (error.code === PG_BASKET_CHANGED) {
      return { ok: false, message: 'Sent from another phone. Reload the page.' };
    }
    return { ok: false, message: describeSendError(error) };
  }
  const v = data as Record<string, unknown> | null;
  const n = (k: string) => (v && Number.isInteger(v[k]) ? (v[k] as number) : null);
  if (n('queued') === null || n('merged') === null || n('skipped') === null) {
    console.error('send basket lines failed', { code: 'bad-response' });
    return { ok: false, message: describeSendError({}) };
  }
  return {
    ok: true,
    queued: n('queued') as number,
    merged: n('merged') as number,
    skipped: n('skipped') as number,
  };
}
