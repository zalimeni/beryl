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
  /** True when the read failed and `checks` is empty for that reason. */
  readFailed?: boolean;
}

/** Used when the read fails: ask about everything, and say nothing is kept. */
const NO_STOCK: ReviewStock = {
  intervalDays: DEFAULT_STOCK_CHECK_DAYS,
  timeZone: null,
  checks: {},
  readFailed: true,
};

/**
 * The stock answers for these ingredients, with the household interval and
 * time zone. A failed read is logged and gives no answers, so the review
 * still opens and asks about every item.
 */
export async function loadReviewStock(
  ingredientIds: readonly string[],
  now: Date = new Date(),
): Promise<ReviewStock> {
  const supabase = await createGroceriesClient();
  const ids = [...new Set(ingredientIds)];
  const settings = await supabase
    .from('household_settings')
    .select('stock_check_days, timezone')
    .maybeSingle();
  if (settings.error) return failed(settings.error.code);
  const intervalDays = settings.data?.stock_check_days ?? DEFAULT_STOCK_CHECK_DAYS;
  const checks =
    ids.length === 0
      ? { data: [], error: null }
      : await supabase
          .from('pantry_checks')
          .select('canonical_ingredient_id, have, checked_at')
          .in('canonical_ingredient_id', ids)
          .gte('checked_at', stockReadCutoff(intervalDays, now))
          .order('checked_at', { ascending: false });
  if (checks.error) return failed(checks.error.code);
  return {
    intervalDays,
    timeZone: settings.data?.timezone ?? null,
    checks: latestChecks(checks.data ?? []),
  };
}

function failed(code: string | undefined): ReviewStock {
  console.error('groceries: load stock checks failed', { code });
  return NO_STOCK;
}

/**
 * Answers older than this never pre-select: the ask-again rule counts
 * calendar days in the household zone, so one extra day covers the zone
 * offset. Older rows are not read, so the read does not grow each week.
 */
export function stockReadCutoff(intervalDays: number, now: Date): string {
  const days =
    Number.isFinite(intervalDays) && intervalDays > 0 ? intervalDays : DEFAULT_STOCK_CHECK_DAYS;
  return new Date(now.getTime() - (days + 1) * 86_400_000).toISOString();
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
