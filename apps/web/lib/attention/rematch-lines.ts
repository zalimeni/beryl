import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { CatalogIndex } from '@beryl/core';
import type { Database } from '../supabase/database.types';
import {
  isMatch,
  partsOf,
  planRematch,
  REMATCH_BATCH,
  type LineUpdate,
  type RematchTotals,
  type StoredLine,
} from './rematch';

export interface RematchBatch extends RematchTotals {
  /** The id to continue after, or null when every line has been read. */
  next: string | null;
}

const IN_CHUNK = 50;
const WRITE_CHUNK = 25;

/** Chunk an array, so no request carries a long list of ids. */
function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * The lines in this batch that a person reported wrong. The line is linked
 * to the report, or the report names its text (cut to 300 characters).
 */
async function reportedLineIds(
  supabase: SupabaseClient<Database>,
  lines: readonly StoredLine[],
  recipeOf: ReadonlyMap<string, string>,
): Promise<Set<string>> {
  const recipeIds = [...new Set(recipeOf.values())];
  const reported = new Set<string>();
  for (const ids of chunks(recipeIds, IN_CHUNK)) {
    const { data, error } = await supabase
      .from('parse_corrections')
      .select('recipe_id, recipe_ingredient_id, original_text')
      .eq('kind', 'reported_wrong')
      .in('recipe_id', ids);
    if (error) throw new Error('load reported lines', { cause: error });
    for (const row of data) {
      for (const line of lines) {
        if (
          row.recipe_ingredient_id === line.id ||
          (row.recipe_ingredient_id === null &&
            row.recipe_id === recipeOf.get(line.id) &&
            row.original_text === line.original_text.slice(0, 300))
        ) {
          reported.add(line.id);
        }
      }
    }
  }
  return reported;
}

/**
 * The section headings of each recipe in the batch, read from the stored
 * lines. A few recipes at a time, so the answer stays under the row limit.
 * A heading that is missed only means a component line is not cleared.
 */
async function sectionsByRecipe(
  supabase: SupabaseClient<Database>,
  recipeIds: readonly string[],
): Promise<Map<string, string[]>> {
  const sections = new Map<string, string[]>();
  for (const ids of chunks([...new Set(recipeIds)], 10)) {
    const { data, error } = await supabase
      .from('recipe_ingredients')
      .select('recipe_id, section, position')
      .in('recipe_id', ids)
      .not('section', 'is', null)
      .order('position');
    if (error) throw new Error('load recipe sections', { cause: error });
    for (const row of data) {
      if (row.section === null) continue;
      const list = sections.get(row.recipe_id) ?? [];
      if (!list.includes(row.section)) list.push(row.section);
      sections.set(row.recipe_id, list);
    }
  }
  return sections;
}

/** Write one update. The guards keep a line that was just fixed untouched. */
async function writeUpdate(
  supabase: SupabaseClient<Database>,
  id: string,
  update: LineUpdate,
): Promise<boolean> {
  const { data, error } = await supabase
    .from('recipe_ingredients')
    .update(update)
    .eq('id', id)
    .eq('kind', 'ingredient')
    .is('canonical_ingredient_id', null)
    .is('fixed_at', null)
    .select('id');
  if (error) throw new Error('write rematched line', { cause: error });
  return data.length > 0;
}

/**
 * Read up to one batch of unmatched, unfixed lines after `after` (by id),
 * match them again, and write the changes. The caller is the signed-in
 * user, so row-level security limits the lines to recipes they can edit and
 * refuses the write to any other role. Safe to repeat: a line that did not
 * change is not written, and a matched line is no longer a candidate.
 */
export async function rematchBatch(
  supabase: SupabaseClient<Database>,
  index: CatalogIndex,
  after: string | null,
  batchSize = REMATCH_BATCH,
): Promise<RematchBatch> {
  let query = supabase
    .from('recipe_ingredients')
    .select('id, recipe_id, section, original_text, item, flag_only_unmatched, needs_review')
    .eq('kind', 'ingredient')
    .is('canonical_ingredient_id', null)
    .is('fixed_at', null)
    .order('id')
    .limit(batchSize);
  if (after !== null) query = query.gt('id', after);
  const { data, error } = await query;
  if (error) throw new Error('load unmatched lines', { cause: error });
  if (data.length === 0) return { read: 0, matched: 0, remaining: 0, next: null };

  const recipeOf = new Map(data.map((row) => [row.id, row.recipe_id]));
  const reported = await reportedLineIds(supabase, data, recipeOf);
  const sections = await sectionsByRecipe(supabase, [...recipeOf.values()]);
  const work: { id: string; update: LineUpdate }[] = [];
  for (const line of data) {
    const parts = partsOf(sections.get(line.recipe_id) ?? []);
    const update = planRematch(line, index, reported.has(line.id), parts);
    if (update !== null) work.push({ id: line.id, update });
  }

  let matched = 0;
  for (const group of chunks(work, WRITE_CHUNK)) {
    const written = await Promise.all(group.map((w) => writeUpdate(supabase, w.id, w.update)));
    written.forEach((ok, i) => {
      if (ok && isMatch((group[i] as (typeof group)[number]).update)) matched += 1;
    });
  }

  const last = (data[data.length - 1] as (typeof data)[number]).id;
  let remaining = 0;
  if (data.length === batchSize) {
    const { count, error: countError } = await supabase
      .from('recipe_ingredients')
      .select('id', { count: 'exact', head: true })
      .eq('kind', 'ingredient')
      .is('canonical_ingredient_id', null)
      .is('fixed_at', null)
      .gt('id', last);
    if (countError) throw new Error('count unmatched lines', { cause: countError });
    remaining = count ?? 0;
  }
  return { read: data.length, matched, remaining, next: remaining > 0 ? last : null };
}
