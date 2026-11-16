// TEMPORARY HAND-WRITTEN ROW TYPES for the recipe tables.
//
// They mirror supabase/migrations. Once generated database types cover these
// tables, delete this file and import the generated types instead.

export type RecipeRole = 'prep' | 'quick' | 'either';
export type RecipeStatus = 'to_try' | 'keep' | 'retired';

export interface RecipeRow {
  id: string;
  title: string;
  source_name: string | null;
  source_url: string | null;
  servings: number | null;
  steps: string[];
  notes: string | null;
  active_minutes: number | null;
  unattended_minutes: number | null;
  role: RecipeRole;
  status: RecipeStatus;
  rating: number | null;
  reviewed_at: string | null;
  /** When true, this recipe's lines never leave the database as shared test data. */
  exclude_from_fixtures: boolean;
  /** Lowercase labels, at most 20, no repeats. Empty when none. */
  tags: string[];
  created_at: string;
  updated_at: string;
}

export interface RecipeIngredientRow {
  id: string;
  recipe_id: string;
  position: number;
  section: string | null;
  original_text: string;
  quantity: number | null;
  quantity_max: number | null;
  unit: string | null;
  canonical_ingredient_id: string | null;
  note: string | null;
  needs_review: boolean;
  /** Name of the matched canonical ingredient, or null. Joined in when a line is loaded with its recipe. */
  canonical_name: string | null;
}

export interface CanonicalIngredientWithAliases {
  id: string;
  name: string;
  ingredient_aliases: { alias: string }[];
}
