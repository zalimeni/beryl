import type { Database, Tables } from '../supabase/database.types';

// Names for the generated grocery types, narrowed to the columns the app
// reads. Regenerate them with `pnpm db:types`; do not write row types by
// hand.

export type GroceryListItemRow = Pick<
  Tables<'grocery_list_items'>,
  'id' | 'title' | 'notes' | 'completed' | 'completed_at' | 'updated_at'
>;

export type GroceryQueueRow = Pick<Tables<'grocery_queue'>, 'id' | 'title' | 'created_at'>;

/**
 * A device row as a member may read it: an admin reads every device, an
 * editor only their own. The token hash is not readable.
 */
export type GroceryDeviceRow = Pick<
  Tables<'grocery_devices'>,
  | 'id'
  | 'name'
  | 'purpose'
  | 'created_by'
  | 'created_at'
  | 'last_used_at'
  | 'last_pull_at'
  | 'last_push_at'
  | 'revoked_at'
>;

type LastSyncReturn = Database['public']['Functions']['grocery_last_sync']['Returns'][number];

/**
 * The row `grocery_last_sync()` returns. Each time is a `max()` over the
 * devices, so it is null before the first sync. The generated type has
 * each `returns table (...)` column as not null, so null is added here.
 */
export type GroceryLastSyncRow = { [K in keyof LastSyncReturn]: LastSyncReturn[K] | null };
