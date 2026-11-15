// TEMPORARY HAND-WRITTEN ROW TYPES for the grocery sync tables.
//
// They mirror supabase/migrations/20261115140000_grocery_sync.sql, and only
// the columns the app reads. Once generated database types cover these
// tables, delete this file and import the generated types instead.

export interface GroceryListItemRow {
  id: string;
  title: string;
  notes: string | null;
  completed: boolean;
  completed_at: string | null;
  updated_at: string;
}

export interface GroceryQueueRow {
  id: string;
  title: string;
  created_at: string;
}

/** A device row as admins may read it. The token hash is not readable. */
export interface GroceryDeviceRow {
  id: string;
  name: string;
  created_at: string;
  last_used_at: string | null;
  last_pull_at: string | null;
  last_push_at: string | null;
  revoked_at: string | null;
}

export interface GroceryLastSyncRow {
  last_pull_at: string | null;
  last_push_at: string | null;
}
