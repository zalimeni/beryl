import 'server-only';
import { chunkByLength } from '../../paprika/dedupe';
import { createRecipesClient } from '../db';
import type { ExistingRecipe } from './replace';
import type { StoredRecipe } from './unchanged';
import { recipeStatus } from '../options';
import type { RecipeCourse, RecipeRole, StoredStatus } from '../types';

// A lookup address must stay short, so ids go in groups.
const QUERY_CHARS = 3000;

export const EXISTING_COLUMNS =
  'id, title, source_name, source_url, image_path, created_at, reviewed_at, notes, status, role, unattended_minutes, exclude_from_fixtures, tags, courses, edited_at';

export interface ExistingRow {
  id: string;
  title: string;
  source_name: string | null;
  source_url: string | null;
  image_path: string | null;
  created_at: string;
  reviewed_at: string | null;
  notes: string | null;
  status: StoredStatus;
  role: RecipeRole;
  unattended_minutes: number | null;
  exclude_from_fixtures: boolean;
  tags: string[];
  courses: RecipeCourse[];
  edited_at: string | null;
}

/** The ids, among `ids`, with a correction or a fixed line: work a person did in To fix. */
export async function idsWithLineWork(ids: readonly string[]): Promise<Set<string>> {
  const found = new Set<string>();
  if (ids.length === 0) return found;
  const supabase = await createRecipesClient();
  for (const group of chunkByLength([...ids], QUERY_CHARS)) {
    const corrections = await supabase
      .from('parse_corrections')
      .select('recipe_id')
      .in('recipe_id', group);
    if (corrections.error) {
      throw new Error('find corrected recipes', { cause: corrections.error });
    }
    for (const row of corrections.data) if (row.recipe_id !== null) found.add(row.recipe_id);

    const fixed = await supabase
      .from('recipe_ingredients')
      .select('recipe_id')
      .in('recipe_id', group)
      .not('fixed_at', 'is', null);
    if (fixed.error) throw new Error('find fixed lines', { cause: fixed.error });
    for (const row of fixed.data) found.add(row.recipe_id);
  }
  return found;
}

/** Saved rows as `ExistingRecipe`s, with the To fix work looked up in one pass. */
export async function toExisting(rows: readonly ExistingRow[]): Promise<ExistingRecipe[]> {
  const worked = await idsWithLineWork(rows.map((row) => row.id));
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    sourceName: row.source_name,
    sourceUrl: row.source_url,
    imagePath: row.image_path,
    createdAt: row.created_at,
    reviewedAt: row.reviewed_at,
    notes: row.notes,
    status: recipeStatus(row.status),
    role: row.role,
    unattendedMinutes: row.unattended_minutes,
    excludeFromFixtures: row.exclude_from_fixtures,
    tags: row.tags,
    courses: row.courses,
    editedAt: row.edited_at,
    hasLineWork: worked.has(row.id),
  }));
}

/** The stored recipe and its lines, to tell whether a replace would change anything. Null when not found. */
export async function loadStoredRecipe(id: string): Promise<StoredRecipe | null> {
  const supabase = await createRecipesClient();
  const recipe = await supabase
    .from('recipes')
    .select(
      'title, source_name, source_url, servings, steps, notes, active_minutes, unattended_minutes, role, status, tags, courses, exclude_from_fixtures',
    )
    .eq('id', id)
    .maybeSingle();
  if (recipe.error) throw new Error('load stored recipe', { cause: recipe.error });
  if (recipe.data === null) return null;
  const lines = await supabase
    .from('recipe_ingredients')
    .select(
      'position, section, original_text, quantity, quantity_max, unit, canonical_ingredient_id, note, needs_review, item, flag_only_unmatched',
    )
    .eq('recipe_id', id)
    .order('position');
  if (lines.error) throw new Error('load stored lines', { cause: lines.error });
  return { ...recipe.data, status: recipeStatus(recipe.data.status), lines: lines.data };
}
