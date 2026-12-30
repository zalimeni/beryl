import 'server-only';
import { TAG_LIMITS, type RecipeIngredientRow } from '@beryl/core';
import type { RecipeRowInput } from './build-rows';
import type { RecipeStatus } from './types';
import { buildLineEdits, type LineEdit } from '../corrections/line-edits';
import { toJson } from '../supabase/args';
import { batchIds } from './bulk-status';
import { createRecipesClient, describeDbError, PG_CHECK_VIOLATION } from './db';
import type { RecipeInput } from './validate';
import { splitSteps } from './steps';
import { removeRecipeImages } from './images/storage';
import { loadStoredRecipe } from './import/existing';
import { isUnchanged } from './import/unchanged';

export type MutationResult<T = undefined> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

/**
 * The lines an update rewrote, with their first readings, so the save can
 * record them as `line_edited`. Reads the stored lines first.
 */
async function loadLineEdits(
  id: string,
  rows: readonly RecipeIngredientRow[],
): Promise<MutationResult<LineEdit[]>> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('recipe_ingredients')
    .select('id, original_text, needs_review, canonical_ingredient_id')
    .eq('recipe_id', id)
    .order('position');
  if (error) return { ok: false, message: describeDbError(error, 'load recipe lines') };
  return {
    ok: true,
    value: buildLineEdits(
      data,
      rows.map((row) => row.original_text),
    ),
  };
}

/**
 * Save a recipe and replace its ingredient lines in one database call
 * (`save_recipe`). With `id` it updates that recipe, otherwise it creates one.
 * Saving counts as a review, so `reviewed_at` is set. A bulk import passes
 * `reviewed: false`, so its recipes stay "not yet reviewed".
 *
 * When an update rewrites the text of a line, the save goes through
 * `save_recipe_recording_edits` instead, which records each rewritten line
 * as `line_edited` in the same transaction as the save. An import that
 * replaces a recipe passes `recordEdits: false`: its new lines are not a
 * person's edits, and recording them would mark the recipe as edited.
 *
 * A row may carry `buyAs` (the editor does; see `buildIngredientRows`). A row
 * without the key keeps the override its line had.
 */
export async function saveRecipe(
  id: string | null,
  input: RecipeInput,
  rows: readonly RecipeRowInput[],
  options: { reviewed?: boolean; recordEdits?: boolean } = {},
): Promise<MutationResult<string>> {
  let edits: LineEdit[] = [];
  if (id !== null && options.recordEdits !== false) {
    const loaded = await loadLineEdits(id, rows);
    if (!loaded.ok) return loaded;
    edits = loaded.value;
  }

  const supabase = await createRecipesClient();
  const recipe = {
    id,
    title: input.title,
    source_name: input.sourceName,
    source_url: input.sourceUrl,
    servings: input.servings,
    steps: splitSteps(input.steps),
    notes: input.notes,
    active_minutes: input.activeMinutes,
    unattended_minutes: input.unattendedMinutes,
    role: input.role,
    status: input.status,
    // Always sent, so clearing the field removes the tags.
    tags: input.tags,
    // Always sent, so clearing every chip removes the courses.
    courses: input.courses,
    reviewed: options.reviewed ?? true,
    // Always sent, so an unticked box turns the switch off.
    exclude_from_fixtures: input.excludeFromFixtures,
  };
  const { data, error } =
    edits.length > 0
      ? await supabase.rpc('save_recipe_recording_edits', {
          recipe: toJson(recipe),
          ingredients: toJson(rows),
          edits: toJson(edits),
        })
      : await supabase.rpc('save_recipe', { recipe: toJson(recipe), ingredients: toJson(rows) });
  if (error) return { ok: false, message: describeDbError(error, 'save_recipe') };
  if (typeof data !== 'string') {
    console.error('save_recipe returned no id');
    return { ok: false, message: 'Something went wrong. Try again.' };
  }
  return { ok: true, value: data };
}

export type ReplaceResult =
  | { readonly ok: true; readonly value: string; readonly unchanged?: boolean }
  | { readonly ok: false; readonly message: string };

/**
 * Replace a recipe with a fresh import, through the same `save_recipe` as
 * every other save. The caller passes values already merged with what is
 * kept (see `mergeForReplace`). `reviewed_at` is left as it is, and the
 * rewritten lines are not recorded as a person's edits. When the stored
 * recipe already holds exactly these values, nothing is written, so
 * `updated_at` does not move, and the result says `unchanged`.
 */
export async function replaceRecipe(
  id: string,
  input: RecipeInput,
  rows: readonly RecipeIngredientRow[],
): Promise<ReplaceResult> {
  try {
    const stored = await loadStoredRecipe(id);
    if (stored !== null && isUnchanged(stored, input, rows)) {
      return { ok: true, value: id, unchanged: true };
    }
  } catch {
    // Cannot compare: write, which is always safe.
    console.error('compare stored recipe failed');
  }
  return saveRecipe(id, input, rows, { reviewed: false, recordEdits: false });
}

/** Change one or more columns of a recipe. A missing or hidden row is an error. */
async function updateRecipe(
  id: string,
  changes: { status: RecipeStatus },
  action: string,
): Promise<MutationResult> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase.from('recipes').update(changes).eq('id', id).select('id');
  if (error) return { ok: false, message: describeDbError(error, action) };
  if (!data || data.length === 0) {
    return { ok: false, message: 'That recipe was not found, or you cannot change it.' };
  }
  return { ok: true, value: undefined };
}

export function setRecipeStatus(id: string, status: RecipeStatus): Promise<MutationResult> {
  return updateRecipe(id, { status }, 'set recipe status');
}

/**
 * Set the status of many recipes. The ids go to `set_recipes_status` in
 * batches of `BULK_BATCH_SIZE`, one call per batch, because the function
 * refuses more. Like `setRecipeStatus`, it leaves `reviewed_at` alone: a
 * status change is not a review. Row-level security skips any recipe the
 * caller cannot change, so the result is the number that changed. If a batch
 * fails, the message says how many changed before it.
 */
export async function setRecipesStatus(
  ids: readonly string[],
  status: RecipeStatus,
): Promise<MutationResult<number>> {
  const supabase = await createRecipesClient();
  let changed = 0;
  for (const batch of batchIds(ids)) {
    const { data, error } = await supabase.rpc('set_recipes_status', {
      recipe_ids: batch,
      new_status: status,
    });
    if (error || typeof data !== 'number') {
      if (!error) console.error('set_recipes_status returned no count');
      const message = error
        ? describeDbError(error, 'set_recipes_status')
        : 'Something went wrong. Try again.';
      return { ok: false, message: failedAfter(message, changed, ids.length) };
    }
    changed += data;
  }
  return { ok: true, value: changed };
}

function failedAfter(message: string, changed: number, total: number): string {
  if (changed === 0) return message;
  return `${message} ${changed} of ${total} recipes were changed before that.`;
}

/**
 * Add (`present`) or remove one tag on many recipes, keeping their other
 * tags. `set_recipes_tag` takes the ids in the same batches as
 * `setRecipesStatus`. `tag` is already cleaned. The function refuses a whole
 * batch when one recipe in it has no room for the tag. The result is the
 * number of recipes that changed. `reviewed_at` is never touched.
 */
export async function setRecipesTag(
  ids: readonly string[],
  tag: string,
  present: boolean,
): Promise<MutationResult<number>> {
  const supabase = await createRecipesClient();
  let changed = 0;
  for (const batch of batchIds(ids)) {
    const { data, error } = await supabase.rpc('set_recipes_tag', {
      recipe_ids: batch,
      tag,
      present,
    });
    if (error || typeof data !== 'number') {
      if (!error) console.error('set_recipes_tag returned no count');
      const message = !error
        ? 'Something went wrong. Try again.'
        : error.code === PG_CHECK_VIOLATION
          ? `A selected recipe already has ${TAG_LIMITS.tags} tags, the most allowed.`
          : describeDbError(error, 'set_recipes_tag');
      return { ok: false, message: failedAfter(message, changed, ids.length) };
    }
    changed += data;
  }
  return { ok: true, value: changed };
}

/**
 * Delete a recipe. Its ingredient lines go with it (cascade). Its picture
 * files are deleted too, after the row is gone, through the Storage API:
 * deleting storage rows by SQL would leave the stored bytes behind. If that
 * step fails the recipe is still deleted, and a leftover file stays private.
 */
export async function deleteRecipe(id: string): Promise<MutationResult> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase.from('recipes').delete().eq('id', id).select('id');
  if (error) return { ok: false, message: describeDbError(error, 'delete recipe') };
  if (!data || data.length === 0) {
    return { ok: false, message: 'That recipe was not found, or you cannot delete it.' };
  }
  try {
    await removeRecipeImages(supabase, id);
  } catch {
    console.error('remove recipe images threw');
  }
  return { ok: true, value: undefined };
}
