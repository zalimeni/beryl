import 'server-only';
import { DEFAULT_STOCK_CHECK_DAYS, type StockCheck } from '@beryl/core';
import { createGroceriesClient } from './db';
import { latestChecks } from './review-stock-input';

/** What the review needs to decide whom to ask again (#376). */
export interface ReviewStock {
  intervalDays: number;
  timeZone: string | null;
  /** The newest answer for each catalog ingredient that has one. */
  checks: Record<string, StockCheck>;
}

/** Used when the read fails: ask about everything, and say nothing is kept. */
const NO_STOCK: ReviewStock = {
  intervalDays: DEFAULT_STOCK_CHECK_DAYS,
  timeZone: null,
  checks: {},
};

/**
 * The stock answers for these ingredients, with the household interval and
 * time zone. A failed read is logged and gives no answers, so the review
 * still opens and asks about every item.
 */
export async function loadReviewStock(ingredientIds: readonly string[]): Promise<ReviewStock> {
  const supabase = await createGroceriesClient();
  const ids = [...new Set(ingredientIds)];
  const [settings, checks] = await Promise.all([
    supabase.from('household_settings').select('stock_check_days, timezone').maybeSingle(),
    ids.length === 0
      ? Promise.resolve({ data: [], error: null })
      : supabase
          .from('pantry_checks')
          .select('canonical_ingredient_id, have, checked_at')
          .in('canonical_ingredient_id', ids)
          .order('checked_at', { ascending: false }),
  ]);
  if (settings.error || checks.error) {
    console.error('groceries: load stock checks failed', {
      code: settings.error?.code ?? checks.error?.code,
    });
    return NO_STOCK;
  }
  return {
    intervalDays: settings.data?.stock_check_days ?? DEFAULT_STOCK_CHECK_DAYS,
    timeZone: settings.data?.timezone ?? null,
    checks: latestChecks(checks.data ?? []),
  };
}

/**
 * Save one answer. The database sets the time and the member. Admins and
 * editors may insert under RLS. Throws on a database error.
 */
export async function recordStockAnswer(
  canonicalIngredientId: string,
  have: boolean,
): Promise<void> {
  const supabase = await createGroceriesClient();
  const { error } = await supabase
    .from('pantry_checks')
    .insert({ canonical_ingredient_id: canonicalIngredientId, have });
  if (error) throw new Error('record stock answer', { cause: error });
}
