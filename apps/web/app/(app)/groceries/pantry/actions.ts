'use server';

import { revalidatePath } from 'next/cache';
import { requireRole } from '../../../../lib/auth/session';
import { recordStockAnswer, recordStockLasts } from '../../../../lib/groceries/review-stock';
import { parseStockAnswer, parseStockLasts } from '../../../../lib/groceries/review-stock-input';
import { TAB_ROLES } from '../../../../lib/nav/tabs';

export type StockResult = { status: 'ok' } | { status: 'error'; message: string };

function describe(what: string, error: unknown): StockResult {
  const code = (error as { cause?: { code?: string } }).cause?.code;
  console.error(`groceries: ${what} failed`, { code });
  return {
    status: 'error',
    message:
      code === '42501'
        ? 'You do not have permission to do that.'
        : 'The answer was not saved. Try again.',
  };
}

/**
 * Set the level of one ingredient (#436). The one action behind every level
 * chip: the grocery review, the Pantry page, and the recipe page. The
 * database stamps the answer with the time and the member. Admins and
 * editors only: row-level security refuses anyone else.
 */
export async function saveStockLevel(raw: unknown): Promise<StockResult> {
  await requireRole(TAB_ROLES.groceries);
  const parsed = parseStockAnswer(raw);
  if (!parsed.ok) return { status: 'error', message: parsed.message };
  try {
    await recordStockAnswer(parsed.value.canonicalIngredientId, parsed.value.level);
  } catch (error) {
    return describe('save stock level', error);
  }
  revalidatePath('/groceries/pantry');
  return { status: 'ok' };
}

/** Set how fast an item is used: Fast, Normal, or Slow (Pantry page). */
export async function saveStockLasts(raw: unknown): Promise<StockResult> {
  await requireRole(TAB_ROLES.groceries);
  const parsed = parseStockLasts(raw);
  if (!parsed.ok) return { status: 'error', message: parsed.message };
  try {
    await recordStockLasts(parsed.value.canonicalIngredientId, parsed.value.lasts);
  } catch (error) {
    return describe('save stock lasts', error);
  }
  revalidatePath('/groceries/pantry');
  return { status: 'ok' };
}
