// TEMPORARY HAND-WRITTEN TYPES for the settings and preferences tables.
//
// They live here, not in database.types.ts, so this change does not edit the
// file that the maintainer regenerates. After the migration is applied and
// the generated types include these tables, delete this file and the cast in
// lib/preferences/client.ts, and import from database.types.ts instead.

export type PreferenceRuleType = 'reduce' | 'avoid_as_main';

export type HouseholdSettingsRow = {
  id: boolean;
  adults: number | null;
  children: number | null;
  min_servings: number | null;
  active_minutes_limit: number | null;
  cooking_days: number[];
  planning_day: number | null;
  /** IANA time zone name. Null means UTC. */
  timezone: string | null;
  option_count: number;
  recency_window_days: number;
  created_at: string;
  updated_at: string;
};

export type HouseholdSettingsUpdate = Partial<
  Omit<HouseholdSettingsRow, 'id' | 'created_at' | 'updated_at'>
>;

export type PreferenceRow = {
  id: string;
  rule_text: string;
  canonical_ingredient_id: string | null;
  rule_type: PreferenceRuleType | null;
  active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type PreferenceInsert = {
  rule_text: string;
  canonical_ingredient_id?: string | null;
  rule_type?: PreferenceRuleType | null;
  active?: boolean;
};

export type PreferenceUpdate = Partial<PreferenceInsert>;

export type PreferenceNoteRow = {
  id: string;
  note_text: string;
  expires_on: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type PreferenceNoteInsert = {
  note_text: string;
  expires_on: string;
};

export type PreferenceNoteUpdate = Partial<PreferenceNoteInsert>;

export type CanonicalIngredientRow = {
  id: string;
  name: string;
};

/** The slice of the database these pages use, in the shape supabase-js expects. */
export type PreferencesDatabase = {
  public: {
    Tables: {
      household_settings: {
        Row: HouseholdSettingsRow;
        Insert: never;
        Update: HouseholdSettingsUpdate;
        Relationships: [];
      };
      preferences: {
        Row: PreferenceRow;
        Insert: PreferenceInsert;
        Update: PreferenceUpdate;
        Relationships: [];
      };
      preference_notes: {
        Row: PreferenceNoteRow;
        Insert: PreferenceNoteInsert;
        Update: PreferenceNoteUpdate;
        Relationships: [];
      };
      canonical_ingredients: {
        Row: CanonicalIngredientRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
    };
    Views: {
      active_preference_notes: {
        Row: PreferenceNoteRow;
        Relationships: [];
      };
    };
    Functions: { [_ in never]: never };
    Enums: { preference_rule_type: PreferenceRuleType };
    CompositeTypes: { [_ in never]: never };
  };
};
