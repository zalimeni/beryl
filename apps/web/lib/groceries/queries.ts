import 'server-only';
import { createGroceriesClient } from './db';
import type {
  GroceryDeviceRow,
  GroceryLastSyncRow,
  GroceryLineRow,
  GroceryLineStatus,
} from './types';

/** How many recently bought items the Groceries page shows. */
export const RECENTLY_BOUGHT_LIMIT = 20;

export interface GroceriesView {
  /** `pending` and `claimed`, oldest first. */
  waiting: GroceryLineRow[];
  /** `on_list`, newest first. */
  onList: GroceryLineRow[];
  /** `bought`, newest first, at most `RECENTLY_BOUGHT_LIMIT`. */
  bought: GroceryLineRow[];
  lastSync: GroceryLastSyncRow;
}

const LINE_COLUMNS =
  'id, title, amount_text, status, status_at, list_name, grocery_queue_recipes(recipes(title))';

interface LineQueryRow {
  id: string;
  title: string;
  amount_text: string | null;
  status: string;
  status_at: string;
  list_name: string | null;
  grocery_queue_recipes: { recipes: { title: string } | null }[];
}

/** Flatten one queue row. Recipe titles are sorted, so the order is steady. */
export function toLineRow(row: LineQueryRow): GroceryLineRow {
  const recipeTitles = row.grocery_queue_recipes
    .map((link) => link.recipes?.title ?? '')
    .filter((title) => title !== '')
    .sort((a, b) => a.localeCompare(b));
  return {
    id: row.id,
    title: row.title,
    amount_text: row.amount_text,
    status: row.status as GroceryLineStatus,
    status_at: row.status_at,
    list_name: row.list_name,
    recipeTitles,
  };
}

/**
 * Everything the Groceries page shows, in parallel: Beryl's own lines by
 * state, and the last sync. A `removed` line is not read. Throws on a
 * database error.
 */
export async function loadGroceries(): Promise<GroceriesView> {
  const supabase = await createGroceriesClient();
  const [waiting, onList, bought, lastSync] = await Promise.all([
    supabase
      .from('grocery_queue')
      .select(LINE_COLUMNS)
      .in('status', ['pending', 'claimed'])
      .order('created_at'),
    supabase
      .from('grocery_queue')
      .select(LINE_COLUMNS)
      .eq('status', 'on_list')
      .order('status_at', { ascending: false }),
    supabase
      .from('grocery_queue')
      .select(LINE_COLUMNS)
      .eq('status', 'bought')
      .order('status_at', { ascending: false })
      .limit(RECENTLY_BOUGHT_LIMIT),
    supabase.rpc('grocery_last_sync').maybeSingle(),
  ]);
  for (const [name, result] of [
    ['waiting lines', waiting],
    ['on-list lines', onList],
    ['bought lines', bought],
    ['last sync', lastSync],
  ] as const) {
    if (result.error) throw new Error(`load grocery ${name}`, { cause: result.error });
  }
  return {
    waiting: (waiting.data ?? []).map(toLineRow),
    onList: (onList.data ?? []).map(toLineRow),
    bought: (bought.data ?? []).map(toLineRow),
    lastSync: lastSync.data ?? { last_pull_at: null, last_push_at: null },
  };
}

/**
 * Devices, newest first. RLS returns every device to an admin, only their own
 * to an editor, and none to anyone else.
 */
export async function loadDevices(): Promise<GroceryDeviceRow[]> {
  const supabase = await createGroceriesClient();
  const { data, error } = await supabase
    .from('grocery_devices')
    .select(
      'id, name, purpose, created_by, created_at, last_used_at, last_pull_at, last_push_at, revoked_at',
    )
    .order('created_at', { ascending: false });
  if (error) throw new Error('load grocery devices', { cause: error });
  return data ?? [];
}
