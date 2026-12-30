import type { Enums, Tables } from '../supabase/database.types';

// Names for the generated recipe types. Regenerate them with
// `pnpm db:types`; do not write row types by hand.

export type RecipeRole = Enums<'recipe_role'>;
/**
 * A status as a row types it. The database enum still holds `retired`, but a
 * check constraint refuses it (#524). Read one with `recipeStatus`.
 */
export type StoredStatus = Enums<'recipe_status'>;
/** The statuses a recipe can have. */
export type RecipeStatus = Exclude<StoredStatus, 'retired'>;
export type RecipeCourse = Enums<'recipe_course'>;

export type RecipeRow = Tables<'recipes'>;

/** An ingredient line as a recipe page shows it. */
export type RecipeIngredientRow = Pick<
  Tables<'recipe_ingredients'>,
  | 'id'
  | 'recipe_id'
  | 'position'
  | 'section'
  | 'original_text'
  | 'quantity'
  | 'quantity_max'
  | 'unit'
  | 'canonical_ingredient_id'
  | 'note'
  | 'needs_review'
  | 'buy_as'
> & {
  /** Name of the matched canonical ingredient, or null. Joined in when a line is loaded with its recipe. */
  canonical_name: string | null;
};
