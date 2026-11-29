import 'server-only';
import { createRecipesClient, PG_INSUFFICIENT_PRIVILEGE, PG_NO_DATA_FOUND } from '../recipes/db';
import { nullableArg, toJson } from '../supabase/args';
import type { Json } from '../supabase/database.types';
import type { FoodGroup, ShelfLifeClass } from './types';
import { buildCorrectionContext, lineWording } from '../corrections/context';
import { loadLine, recordCorrection } from '../corrections/record';
import { aliasToRemember, parseMatchOutcome, wordingToSend, type AliasResult } from './alias';

export type Outcome<T = undefined> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

const PG_FOREIGN_KEY_VIOLATION = '23503';
const PG_CHECK_VIOLATION = '23514';

type DbError = { code?: string; message: string };

/** A short message for people. Unexpected errors are logged by code only. */
export function describe(error: DbError, action: string): string {
  if (error.code === PG_INSUFFICIENT_PRIVILEGE) return 'You do not have permission to do that.';
  if (error.code === PG_NO_DATA_FOUND) {
    return 'That line was not found. It may have been changed or deleted.';
  }
  if (error.code === PG_FOREIGN_KEY_VIOLATION) {
    return 'That ingredient no longer exists. Reload the page and try again.';
  }
  if (error.code === PG_CHECK_VIOLATION) {
    return 'Those values are not allowed. Check the amounts and try again.';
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
    .maybeSingle();
  if (byName.error) return { ok: false, message: describe(byName.error, 'find ingredient') };
  if (byName.data) return { ok: true, value: byName.data };

  const byAlias = await supabase
    .from('ingredient_aliases')
    .select('canonical_ingredients(id, name)')
    .eq('alias', wording)
    .maybeSingle();
  if (byAlias.error) return { ok: false, message: describe(byAlias.error, 'find alias') };
  return { ok: true, value: byAlias.data?.canonical_ingredients ?? null };
}

/** What a match did: the ingredient, and what happened to the wording. */
export interface MatchResult {
  ingredient: IngredientRef;
  /** True when "New ingredient" made the ingredient. */
  created: boolean;
  /** The wording to remember as an alias, or null for none. */
  alias: string | null;
  aliasResult: AliasResult;
  /** How many other lines with the same wording were matched too. */
  alsoMatched: number;
}

const NOT_FOUND = 'That line was not found. It may have been changed or deleted.';

/**
 * "Match to ingredient", in one database call (`match_ingredient_line`): point
 * the line at the ingredient, clear its flag, record `matched_ingredient`,
 * and, with `remember`, add the stored item as an alias. When the
 * wording is the ingredient's name or ends up as its alias, the database
 * also matches every other unmatched line with that item and reports how
 * many. They
 * succeed or fail together, so a fix never lacks its record.
 */
export async function matchLine(
  lineId: string,
  ingredient: IngredientRef,
  remember: boolean,
): Promise<Outcome<MatchResult>> {
  const loaded = await loadLine(lineId);
  if (!loaded.ok) return { ok: false, message: describe(loaded.error, 'load line') };
  if (!loaded.line) return { ok: false, message: NOT_FOUND };

  const item = lineWording(loaded.line);
  const alias = aliasToRemember(remember, item, ingredient.name);
  const supabase = await createRecipesClient();
  const { data, error } = await supabase.rpc('match_ingredient_line', {
    line_id: lineId,
    new_canonical_id: ingredient.id,
    add_alias: nullableArg(wordingToSend(remember, item)),
    kind: 'matched_ingredient',
    correction: toJson(buildCorrectionContext(loaded.line, { storedWording: true })),
  });
  if (error) return { ok: false, message: describe(error, 'match ingredient line') };
  const outcome = parseMatchOutcome(data);
  return {
    ok: true,
    value: {
      ingredient,
      created: false,
      alias,
      aliasResult: outcome.alias,
      alsoMatched: outcome.alsoMatched,
    },
  };
}

interface CreatedRow {
  ingredient_id: string;
  name: string;
  created: boolean;
  alias: unknown;
  also_matched: unknown;
}

function isCreatedRow(value: unknown): value is CreatedRow {
  if (typeof value !== 'object' || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.ingredient_id === 'string' &&
    typeof row.name === 'string' &&
    typeof row.created === 'boolean'
  );
}

/**
 * "New ingredient", in one database call (`create_ingredient_for_line`):
 * find the ingredient by name or alias, or create it, then match the line as
 * `matchLine` does. The record is `new_ingredient` when it was created and
 * `matched_ingredient` when it existed. If anything fails, no ingredient is
 * left behind, so trying again is safe.
 */
export async function createIngredientForLine(
  lineId: string,
  input: { name: string; foodGroup: FoodGroup; shelfLife: ShelfLifeClass },
  remember: boolean,
): Promise<Outcome<MatchResult>> {
  const loaded = await loadLine(lineId);
  if (!loaded.ok) return { ok: false, message: describe(loaded.error, 'load line') };
  if (!loaded.line) return { ok: false, message: NOT_FOUND };

  // The wording is the stored item, not a fresh parse. The database adds no
  // alias when the wording is the name of the ingredient it ends up matching, but still matches the other lines.
  const item = lineWording(loaded.line);
  const alias = aliasToRemember(remember, item, input.name);
  const supabase = await createRecipesClient();
  const { data, error } = await supabase.rpc('create_ingredient_for_line', {
    line_id: lineId,
    ingredient: {
      name: input.name,
      food_group: input.foodGroup,
      shelf_life_class: input.shelfLife,
    },
    add_alias: nullableArg(wordingToSend(remember, item)),
    correction: toJson(buildCorrectionContext(loaded.line, { storedWording: true })),
  });
  if (error) return { ok: false, message: describe(error, 'create ingredient for line') };
  if (!isCreatedRow(data)) {
    console.error('create_ingredient_for_line returned an unexpected shape');
    return { ok: false, message: 'Something went wrong. Try again.' };
  }
  const outcome = parseMatchOutcome(data);
  return {
    ok: true,
    value: {
      ingredient: { id: data.ingredient_id, name: data.name },
      created: data.created,
      alias,
      aliasResult: outcome.alias,
      alsoMatched: outcome.alsoMatched,
    },
  };
}

/**
 * "Looks right": the flag was a false alarm. Records `confirmed_right`, which
 * also clears the flag in the same transaction. The current match is kept.
 */
export async function keepLine(lineId: string): Promise<Outcome> {
  const loaded = await loadLine(lineId);
  if (!loaded.ok) return { ok: false, message: describe(loaded.error, 'load line') };
  if (!loaded.line || !loaded.line.needs_review) {
    return { ok: false, message: 'That line was already checked, or you cannot change it.' };
  }
  const error = await recordCorrection(lineId, 'confirmed_right', loaded.line);
  if (error) return { ok: false, message: describe(error, 'keep line') };
  return { ok: true, value: undefined };
}

/** Mark an open item resolved, by this person, now. */
export async function resolveItem(itemId: string, userId: string, detail?: Json): Promise<Outcome> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('attention_items')
    .update({
      resolved_at: new Date().toISOString(),
      resolved_by: userId,
      ...(detail === undefined ? {} : { detail }),
    })
    .eq('id', itemId)
    .is('resolved_at', null)
    .select('id');
  if (error) return { ok: false, message: describe(error, 'resolve item') };
  if (!data || data.length === 0) {
    return { ok: false, message: 'That item was already resolved, or you cannot change it.' };
  }
  return { ok: true, value: undefined };
}

/** Reopen a resolved item. It goes back to the open list. */
export async function reopenItem(itemId: string): Promise<Outcome> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('attention_items')
    .update({ resolved_at: null, resolved_by: null })
    .eq('id', itemId)
    .not('resolved_at', 'is', null)
    .select('id');
  if (error) return { ok: false, message: describe(error, 'reopen item') };
  if (!data || data.length === 0) {
    return { ok: false, message: 'That item is already open, or you cannot change it.' };
  }
  return { ok: true, value: undefined };
}
