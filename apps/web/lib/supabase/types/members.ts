// TEMPORARY HAND-WRITTEN TYPES for public.add_member_by_email().
//
// database.types.ts is replaced wholesale by generated types, so this
// function's types live here until the maintainer regenerates that file
// after the migration is applied. Then delete this file and call
// `supabase.rpc('add_member_by_email', ...)` on the normal client.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../database.types';

type PublicSchema = Database['public'];

export type AddMemberByEmailArgs = {
  member_email: string;
  member_role: PublicSchema['Enums']['member_role'];
  member_display_name?: string | null;
};

export type MemberFunctions = {
  add_member_by_email: { Args: AddMemberByEmailArgs; Returns: string };
};

/** The hand-written Database type plus the functions above. */
export type DatabaseWithMemberFunctions = Omit<Database, 'public'> & {
  public: Omit<PublicSchema, 'Functions'> & {
    Functions: PublicSchema['Functions'] & MemberFunctions;
  };
};

/**
 * View a client through the wider type. This changes types only: it is the
 * same client, with the same session and the same row-level security.
 */
export function withMemberFunctions(
  client: SupabaseClient<Database>,
): SupabaseClient<DatabaseWithMemberFunctions> {
  return client as unknown as SupabaseClient<DatabaseWithMemberFunctions>;
}
