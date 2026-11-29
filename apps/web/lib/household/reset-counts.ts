import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../supabase/database.types';

type Client = SupabaseClient<Database>;

/** What a reset would delete, counted now. */
export interface ResetCounts {
  recipes: number;
  planEntries: number;
  cookedMeals: number;
  groceryLines: number;
  groceryPurchases: number;
  toFixItems: number;
  corrections: number;
  pictures: number;
  failedImports: number;
}

async function countOf(
  promise: PromiseLike<{ count: number | null; error: unknown }>,
  what: string,
) {
  const { count, error } = await promise;
  if (error) throw new Error(`count ${what}`, { cause: error });
  return count ?? 0;
}

/**
 * Count each kind of row as the signed-in admin. Row-level security applies.
 * Returns null when a count fails, so the page can show the section without
 * counts instead of breaking.
 */
export async function tryLoadResetCounts(supabase: Client): Promise<ResetCounts | null> {
  try {
    return await loadResetCounts(supabase);
  } catch (error) {
    console.error('reset counts failed', {
      cause: error instanceof Error ? error.message : 'unknown',
    });
    return null;
  }
}

/** Count each kind of row as the signed-in admin. Row-level security applies. */
export async function loadResetCounts(supabase: Client): Promise<ResetCounts> {
  const head = { count: 'exact', head: true } as const;
  const [
    recipes,
    planEntries,
    cookedMeals,
    groceryLines,
    groceryPurchases,
    toFixItems,
    corrections,
    pictures,
    failedImports,
  ] = await Promise.all([
    countOf(supabase.from('recipes').select('id', head), 'recipes'),
    countOf(supabase.from('plan_entries').select('id', head), 'plan entries'),
    countOf(supabase.from('cooked_meals').select('id', head), 'cooked meals'),
    countOf(supabase.from('grocery_queue').select('id', head), 'grocery lines'),
    countOf(supabase.from('grocery_purchases').select('id', head), 'grocery purchases'),
    countOf(supabase.from('attention_items').select('id', head), 'to fix items'),
    countOf(supabase.from('parse_corrections').select('id', head), 'corrections'),
    countOf(supabase.from('recipes').select('id', head).not('image_path', 'is', null), 'pictures'),
    countOf(
      supabase.from('attention_items').select('id', head).eq('kind', 'import_failed'),
      'failed imports',
    ),
  ]);
  return {
    recipes,
    planEntries,
    cookedMeals,
    groceryLines,
    groceryPurchases,
    toFixItems,
    corrections,
    pictures,
    failedImports,
  };
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** The lines of the "will be deleted" list, in order, with live counts. */
export function deletedLines(c: ResetCounts): string[] {
  return [
    plural(c.recipes, 'recipe', 'recipes') + ' and their ingredient lines',
    plural(c.planEntries, 'plan entry', 'plan entries'),
    plural(c.cookedMeals, 'cooked meal', 'cooked meals'),
    `${plural(c.groceryLines, 'grocery line', 'grocery lines')} and ${plural(c.groceryPurchases, 'purchase', 'purchases')}`,
    `${plural(c.toFixItems, 'To fix item', 'To fix items')}, including ${plural(c.failedImports, 'failed import', 'failed imports')}`,
    plural(c.corrections, 'correction', 'corrections'),
    plural(c.pictures, 'picture', 'pictures'),
    'The import log',
    'The stock answers (Have it and Need it)',
  ];
}

/** The list shown when the counts could not be loaded. */
export const UNCOUNTED_LINES: readonly string[] = [
  'Recipes and their ingredient lines',
  'Plan entries and cooked meals',
  'Grocery lines and purchases',
  'To fix items, including failed imports',
  'Corrections',
  'Pictures',
  'The import log',
  'The stock answers (Have it and Need it)',
];

/** What stays. It does not change with the counts. */
export const KEPT_LINES: readonly string[] = [
  'Members and their roles',
  'Devices',
  'Household settings and preferences',
  'The ingredient catalog, unless you tick the box below',
];
