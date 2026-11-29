import 'server-only';
import { createGroceriesClient } from './db';
import { buildPantryRows, type PantryRow } from './pantry-rows';
import { loadReviewStock, stockReadCutoff, type ReviewStock } from './review-stock';

/** The most items the page loads. It keeps the query small. */
const PANTRY_LIMIT = 200;

export interface PantryPage {
  rows: PantryRow[];
  mode: ReviewStock['mode'];
}

/**
 * The Pantry page's items (#436): pantry-kind items that a recipe uses, and
 * anything with a stock answer, with each item's level now. Throws on a
 * database error.
 */
export async function loadPantry(now: Date = new Date()): Promise<PantryPage> {
  const supabase = await createGroceriesClient();
  const [pantry, usage, answered] = await Promise.all([
    supabase.from('canonical_ingredients').select('id').eq('buy_as', 'pantry'),
    supabase.from('catalog_usage').select('ingredient_id').gt('recipe_lines', 0),
    supabase
      .from('pantry_checks')
      .select('canonical_ingredient_id')
      .gte('checked_at', stockReadCutoff(now)),
  ]);
  for (const r of [pantry, usage, answered]) {
    if (r.error) throw new Error('load pantry', { cause: r.error });
  }
  const used = new Set((usage.data ?? []).map((r) => r.ingredient_id));
  const ids = new Set<string>([
    ...(pantry.data ?? []).map((r) => r.id).filter((id) => used.has(id)),
    ...(answered.data ?? []).map((r) => r.canonical_ingredient_id),
  ]);
  const stock = await loadReviewStock([...ids].slice(0, PANTRY_LIMIT), now);
  if (stock.readFailed) throw new Error('load pantry', { cause: { code: 'stock' } });
  return {
    rows: buildPantryRows(stock.catalog, stock.checks, stock.uses, stock.mode),
    mode: stock.mode,
  };
}
