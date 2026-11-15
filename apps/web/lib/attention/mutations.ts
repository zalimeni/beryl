import 'server-only';
import { parseIngredientLine } from '@beryl/core';
import { createRecipesClient, PG_INSUFFICIENT_PRIVILEGE, PG_NO_DATA_FOUND } from '../recipes/db';
import type { FoodGroup, ShelfLifeClass } from '../supabase/types/attention';
import { aliasToRemember } from './alias';

export type Outcome<T = undefined> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

const PG_FOREIGN_KEY_VIOLATION = '23503';
const PG_UNIQUE_VIOLATION = '23505';

type DbError = { code?: string; message: string };

/** A short message for people. Unexpected errors are logged by code only. */
function describe(error: DbError, action: string): string {
  if (error.code === PG_INSUFFICIENT_PRIVILEGE) return 'You do not have permission to do that.';
  if (error.code === PG_NO_DATA_FOUND) {
    return 'That line was not found. It may have been changed or deleted.';
  }
  if (error.code === PG_FOREIGN_KEY_VIOLATION) {
    return 'That ingredient no longer exists. Reload the page and try again.';
  }
  console.error(`${action} failed`, { code: error.code });
  return 'Something went wrong. Try again.';
}

export interface IngredientRef {
  id: string;
  name: string;
}

/** Find a canonical ingredient by its name, or else by an alias. Null when neither matches. */
export async function findIngredient(wording: string): Promise<Outcome<IngredientRef | null>> {
  const supabase = await createRecipesClient();
  const byName = await supabase
    .from('canonical_ingredients')
    .select('id, name')
    .eq('name', wording)
    .maybeSingle<IngredientRef>();
  if (byName.error) return { ok: false, message: describe(byName.error, 'find ingredient') };
  if (byName.data) return { ok: true, value: byName.data };

  const byAlias = await supabase
    .from('ingredient_aliases')
    .select('canonical_ingredients(id, name)')
    .eq('alias', wording)
    .maybeSingle<{ canonical_ingredients: IngredientRef | null }>();
  if (byAlias.error) return { ok: false, message: describe(byAlias.error, 'find alias') };
  return { ok: true, value: byAlias.data?.canonical_ingredients ?? null };
}

/** Create a canonical ingredient. The name must already be lowercase. */
export async function createIngredient(input: {
  name: string;
  foodGroup: FoodGroup;
  shelfLife: ShelfLifeClass;
}): Promise<Outcome<IngredientRef>> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('canonical_ingredients')
    .insert({
      name: input.name,
      food_group: input.foodGroup,
      shelf_life_class: input.shelfLife,
    })
    .select('id, name')
    .single<IngredientRef>();
  if (error) {
    if (error.code === PG_UNIQUE_VIOLATION) {
      // Someone added the same name a moment ago. Use theirs.
      const existing = await findIngredient(input.name);
      if (existing.ok && existing.value) return { ok: true, value: existing.value };
    }
    return { ok: false, message: describe(error, 'create ingredient') };
  }
  return { ok: true, value: data };
}

/**
 * Point a line at an ingredient and clear its flag, in one database call
 * (`resolve_ingredient_line`). With `remember`, the item the parser read
 * from the line is also added as an alias of the ingredient.
 */
export async function resolveLine(
  lineId: string,
  ingredient: IngredientRef,
  remember: boolean,
): Promise<Outcome<{ remembered: string | null }>> {
  const supabase = await createRecipesClient();

  const { data: line, error: lineError } = await supabase
    .from('recipe_ingredients')
    .select('original_text')
    .eq('id', lineId)
    .maybeSingle<{ original_text: string }>();
  if (lineError) return { ok: false, message: describe(lineError, 'load line') };
  if (!line) {
    return { ok: false, message: 'That line was not found. It may have been changed or deleted.' };
  }

  const alias = aliasToRemember(
    remember,
    parseIngredientLine(line.original_text).item,
    ingredient.name,
  );
  const { error } = await supabase.rpc('resolve_ingredient_line', {
    line_id: lineId,
    new_canonical_id: ingredient.id,
    add_alias: alias,
  });
  if (error) return { ok: false, message: describe(error, 'resolve ingredient line') };
  return { ok: true, value: { remembered: alias } };
}

/** "Looks right": clear the flag and keep the current match. */
export async function keepLine(lineId: string): Promise<Outcome> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('recipe_ingredients')
    .update({ needs_review: false })
    .eq('id', lineId)
    .eq('needs_review', true)
    .select('id');
  if (error) return { ok: false, message: describe(error, 'keep line') };
  if (!data || data.length === 0) {
    return { ok: false, message: 'That line was already checked, or you cannot change it.' };
  }
  return { ok: true, value: undefined };
}

/** Mark an open item resolved, by this person, now. */
export async function resolveItem(itemId: string, userId: string): Promise<Outcome> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('attention_items')
    .update({ resolved_at: new Date().toISOString(), resolved_by: userId })
    .eq('id', itemId)
    .is('resolved_at', null)
    .select('id');
  if (error) return { ok: false, message: describe(error, 'resolve item') };
  if (!data || data.length === 0) {
    return { ok: false, message: 'That item was already resolved, or you cannot change it.' };
  }
  return { ok: true, value: undefined };
}
