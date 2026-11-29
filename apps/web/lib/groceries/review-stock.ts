import 'server-only';
import {
  DEFAULT_STOCK_CHECK_DAYS,
  isStockLasts,
  isStockMode,
  STOCK_ESTIMATE_DAYS,
  type StockInputs,
  type StockLasts,
  type StockLevel,
} from '@beryl/core';
import { createGroceriesClient } from './db';
import {
  latestChecks,
  usesSince,
  type CatalogFacts,
  type CookLine,
  type CookRow,
} from './review-stock-input';

/** What the review, the Pantry page, and the recipe page need to show stock (#376, #436). */
export interface ReviewStock extends StockInputs {
  /** The catalog facts of each ingredient asked about (name, kind, lasts). */
  catalog: Record<string, CatalogFacts>;
  /** True when a read failed and the answers are empty for that reason. */
  readFailed?: boolean;
}

/** Used when a read fails: ask about everything, and say nothing is kept. */
const NO_STOCK: ReviewStock = {
  mode: 'smart',
  intervalDays: DEFAULT_STOCK_CHECK_DAYS,
  timeZone: null,
  checks: {},
  lasts: {},
  uses: {},
  catalog: {},
  readFailed: true,
};

/**
 * The stock answers for these ingredients, with the household mode, interval
 * and time zone, each item's "lasts", and the uses since each answer (from
 * the cooked log). A failed read is logged and gives no answers, so the page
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
    .select('stock_check_days, stock_mode, timezone')
    .maybeSingle();
  if (settings.error) return failed(settings.error.code);
  const mode = isStockMode(settings.data?.stock_mode) ? settings.data.stock_mode : 'smart';
  const intervalDays = settings.data?.stock_check_days ?? DEFAULT_STOCK_CHECK_DAYS;
  const base: ReviewStock = {
    mode,
    intervalDays,
    timeZone: settings.data?.timezone ?? null,
    checks: {},
    lasts: {},
    uses: {},
    catalog: {},
  };
  if (ids.length === 0) return base;

  const [catalogRows, checkRows] = await Promise.all([
    supabase.from('canonical_ingredients').select('id, name, buy_as, stock_lasts').in('id', ids),
    supabase
      .from('pantry_checks')
      .select('canonical_ingredient_id, level, checked_at')
      .in('canonical_ingredient_id', ids)
      .gte('checked_at', stockReadCutoff(now))
      .order('checked_at', { ascending: false }),
  ]);
  if (catalogRows.error) return failed(catalogRows.error.code);
  if (checkRows.error) return failed(checkRows.error.code);

  const catalog: Record<string, CatalogFacts> = {};
  const lasts: Record<string, StockLasts> = {};
  for (const row of catalogRows.data ?? []) {
    const l = isStockLasts(row.stock_lasts) ? row.stock_lasts : 'normal';
    catalog[row.id] = { name: row.name, buyAs: row.buy_as, lasts: l };
    lasts[row.id] = l;
  }
  const checks = latestChecks(
    (checkRows.data ?? []).map((r) => ({
      canonical_ingredient_id: r.canonical_ingredient_id,
      level: r.level as StockLevel,
      checked_at: r.checked_at,
    })),
  );
  // The estimate is off in "never" mode, so the cooked log is not read.
  if (mode === 'never' || Object.keys(checks).length === 0) {
    return { ...base, checks, lasts, catalog };
  }
  const used = await loadUses(checks, catalog);
  if (used === null) return failed(undefined);
  return { ...base, checks, lasts, catalog, uses: used };
}

/** The uses since each answer, from the cooked log. Null when a read fails. */
async function loadUses(
  checks: ReturnType<typeof latestChecks>,
  catalog: Record<string, CatalogFacts>,
): Promise<Record<string, number[]> | null> {
  const supabase = await createGroceriesClient();
  const since = Object.values(checks)
    .map((c) => new Date(c.checkedAt).toISOString())
    .sort()[0] as string;
  const cooked = await supabase
    .from('cooked_meals')
    .select('created_at, recipe_id, plan_entries(batch)')
    .gt('created_at', since);
  if (cooked.error) {
    console.error('groceries: load cooked log failed', { code: cooked.error.code });
    return null;
  }
  const cooks: CookRow[] = (cooked.data ?? []).map((c) => {
    const entry = Array.isArray(c.plan_entries) ? c.plan_entries[0] : c.plan_entries;
    const batch = Number(entry?.batch);
    return {
      createdAt: c.created_at,
      recipeId: c.recipe_id,
      batch: Number.isFinite(batch) && batch > 0 ? batch : 1,
    };
  });
  if (cooks.length === 0) return usesSince(checks, [], [], catalog);
  const lineRows = await supabase
    .from('recipe_ingredients')
    .select('recipe_id, canonical_ingredient_id, quantity, quantity_max, unit, buy_as')
    .in('recipe_id', [...new Set(cooks.map((c) => c.recipeId))])
    .in('canonical_ingredient_id', Object.keys(checks));
  if (lineRows.error) {
    console.error('groceries: load cooked lines failed', { code: lineRows.error.code });
    return null;
  }
  const lines: CookLine[] = (lineRows.data ?? []).flatMap((l) =>
    l.canonical_ingredient_id
      ? [
          {
            recipeId: l.recipe_id,
            canonicalIngredientId: l.canonical_ingredient_id,
            quantity: l.quantity,
            quantityMax: l.quantity_max,
            unit: l.unit,
            lineBuyAs: l.buy_as,
          },
        ]
      : [],
  );
  return usesSince(checks, cooks, lines, catalog);
}

function failed(code: string | undefined): ReviewStock {
  console.error('groceries: load stock checks failed', { code });
  return NO_STOCK;
}

/**
 * Answers older than this are not read, so the read does not grow for ever:
 * the estimate ignores an answer more than `STOCK_ESTIMATE_DAYS` old.
 */
export function stockReadCutoff(now: Date): string {
  return new Date(now.getTime() - STOCK_ESTIMATE_DAYS * 86_400_000).toISOString();
}

/**
 * Save one answer. The database sets the time and the member. Admins and
 * editors may insert under RLS. Throws on a database error.
 */
export async function recordStockAnswer(
  canonicalIngredientId: string,
  level: StockLevel,
): Promise<void> {
  const supabase = await createGroceriesClient();
  const { error } = await supabase
    .from('pantry_checks')
    .insert({ canonical_ingredient_id: canonicalIngredientId, level });
  if (error) throw new Error('record stock answer', { cause: error });
}

/** Save an item's "lasts" setting on the catalog. Throws on a database error. */
export async function recordStockLasts(
  canonicalIngredientId: string,
  lasts: StockLasts,
): Promise<void> {
  const supabase = await createGroceriesClient();
  const { data, error } = await supabase
    .from('canonical_ingredients')
    .update({ stock_lasts: lasts })
    .eq('id', canonicalIngredientId)
    .select('id');
  if (error) throw new Error('record stock lasts', { cause: error });
  // RLS hides a row the caller may not change: no error, no row.
  if ((data ?? []).length === 0) {
    throw new Error('record stock lasts', { cause: { code: '42501' } });
  }
}
