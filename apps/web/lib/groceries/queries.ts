import 'server-only';
import { createGroceriesClient } from './db';
import type {
  GroceryDeviceRow,
  GroceryLastSyncRow,
  GroceryListItemRow,
  GroceryQueueRow,
} from './types';

/** How many recently bought items the Groceries page shows. */
export const RECENTLY_BOUGHT_LIMIT = 20;

export interface GroceriesView {
  open: GroceryListItemRow[];
  bought: GroceryListItemRow[];
  queued: GroceryQueueRow[];
  lastSync: GroceryLastSyncRow;
}

const ITEM_COLUMNS = 'id, title, notes, completed, completed_at, updated_at';

/** Everything the Groceries page shows, in parallel. Throws on a database error. */
export async function loadGroceries(): Promise<GroceriesView> {
  const supabase = await createGroceriesClient();
  const [open, bought, queued, lastSync] = await Promise.all([
    supabase
      .from('grocery_list_items')
      .select(ITEM_COLUMNS)
      .eq('completed', false)
      .order('title_norm')
      .overrideTypes<GroceryListItemRow[], { merge: false }>(),
    supabase
      .from('grocery_list_items')
      .select(ITEM_COLUMNS)
      .eq('completed', true)
      .order('completed_at', { ascending: false, nullsFirst: false })
      .order('updated_at', { ascending: false })
      .limit(RECENTLY_BOUGHT_LIMIT)
      .overrideTypes<GroceryListItemRow[], { merge: false }>(),
    supabase
      .from('grocery_queue')
      .select('id, title, created_at')
      .is('delivered_at', null)
      .order('created_at')
      .overrideTypes<GroceryQueueRow[], { merge: false }>(),
    supabase.rpc('grocery_last_sync').maybeSingle<GroceryLastSyncRow>(),
  ]);
  for (const [name, result] of [
    ['open items', open],
    ['bought items', bought],
    ['queue', queued],
    ['last sync', lastSync],
  ] as const) {
    if (result.error) throw new Error(`load grocery ${name}`, { cause: result.error });
  }
  return {
    open: open.data ?? [],
    bought: bought.data ?? [],
    queued: queued.data ?? [],
    lastSync: lastSync.data ?? { last_pull_at: null, last_push_at: null },
  };
}

/** Every device, newest first. Admins only; RLS returns none to anyone else. */
export async function loadDevices(): Promise<GroceryDeviceRow[]> {
  const supabase = await createGroceriesClient();
  const { data, error } = await supabase
    .from('grocery_devices')
    .select('id, name, created_at, last_used_at, last_pull_at, last_push_at, revoked_at')
    .order('created_at', { ascending: false })
    .overrideTypes<GroceryDeviceRow[], { merge: false }>();
  if (error) throw new Error('load grocery devices', { cause: error });
  return data ?? [];
}
