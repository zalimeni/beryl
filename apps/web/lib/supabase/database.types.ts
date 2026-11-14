// TEMPORARY HAND-WRITTEN TYPES. Replace this whole file with generated types.
//
// The maintainer generates the real file from the remote project after the
// migration is applied:
//
//   supabase gen types --lang typescript --linked > apps/web/lib/supabase/database.types.ts
//
// This file mirrors the shape that command produces, but covers only what the
// app uses today. Keep every hand-written row type in this file so the
// generated file can replace it without other changes.

export type Database = {
  public: {
    Tables: {
      members: {
        Row: {
          user_id: string;
          role: Database['public']['Enums']['member_role'];
          display_name: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          role: Database['public']['Enums']['member_role'];
          display_name?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          role?: Database['public']['Enums']['member_role'];
          display_name?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      can_claim_first_admin: { Args: never; Returns: boolean };
      claim_first_admin: { Args: never; Returns: undefined };
      current_member_role: {
        Args: never;
        Returns: Database['public']['Enums']['member_role'];
      };
    };
    Enums: {
      member_role: 'admin' | 'editor' | 'groceries';
    };
    CompositeTypes: { [_ in never]: never };
  };
};
