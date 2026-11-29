import { PARTIAL_DETAIL_REASON } from '../recipes/import/attention';
import 'server-only';
import { createPreferencesClient } from '../preferences/client';
import { createRecipesClient } from '../recipes/db';
import { valuesForLine, type FixFormValues } from '../corrections/fix-reading';
import type { AttentionKind, UnmatchedWordingRow } from './types';
import type { FlaggedLine } from './line-view';

export interface FlaggedRecipe {
  id: string;
  title: string;
  lines: FlaggedLine[];
}

// `lines_to_fix` is a view, so every generated column of it allows null.
// The view keeps the not-null columns of `recipe_ingredients`, so the
// queries below give this shape instead.
interface RawFlaggedRecipe {
  id: string;
  title: string;
  lines_to_fix: (Omit<FlaggedLine, 'canonical_name'> & {
    canonical_ingredients: { name: string } | null;
  })[];
}

// `lines_to_fix` is a view of the flagged lines that need reading: it leaves
// out new wordings (see `listUnmatchedWordings`) but keeps a line reported
// wrong. `!inner` keeps only recipes that have such a line.
const FLAGGED_SELECT = `id, title, lines_to_fix!inner(
  id, position, original_text, quantity, quantity_max, unit, note,
  canonical_ingredient_id, canonical_ingredients(name)
)`;

function toFlaggedRecipe(raw: RawFlaggedRecipe): FlaggedRecipe {
  return {
    id: raw.id,
    title: raw.title,
    lines: raw.lines_to_fix.map(({ canonical_ingredients, ...line }) => ({
      ...line,
      canonical_name: canonical_ingredients?.name ?? null,
    })),
  };
}

export interface FlaggedRecipes {
  recipes: FlaggedRecipe[];
  /** True when more recipes have flagged lines than `recipes` holds. */
  hasMore: boolean;
}

/**
 * Recipes that have flagged lines, by title, with those lines. `limit` caps
 * the recipes. `pinnedId` is a recipe to show first even when it falls
 * beyond the cap, so a link from that recipe always lands on it.
 */
export async function listFlaggedRecipes(
  limit: number,
  pinnedId: string | null,
): Promise<FlaggedRecipes> {
  const supabase = await createRecipesClient();

  let pinned: FlaggedRecipe | null = null;
  if (pinnedId !== null) {
    const { data, error } = await supabase
      .from('recipes')
      .select(FLAGGED_SELECT)
      .eq('id', pinnedId)
      .order('position', { referencedTable: 'lines_to_fix' })
      .maybeSingle<RawFlaggedRecipe>();
    if (error) throw new Error('load pinned flagged recipe', { cause: error });
    pinned = data ? toFlaggedRecipe(data) : null;
  }

  let query = supabase.from('recipes').select(FLAGGED_SELECT);
  if (pinned !== null) query = query.neq('id', pinned.id);
  const { data, error } = await query
    .order('title')
    .order('id')
    .order('position', { referencedTable: 'lines_to_fix' })
    .limit(limit + 1)
    .overrideTypes<RawFlaggedRecipe[], { merge: false }>();
  if (error) throw new Error('load flagged recipes', { cause: error });

  const rows = data.slice(0, limit).map(toFlaggedRecipe);
  return { recipes: pinned ? [pinned, ...rows] : rows, hasMore: data.length > limit };
}

export interface IncompleteRecipe {
  id: string;
  title: string;
  missingIngredients: boolean;
  missingSteps: boolean;
}

export const INCOMPLETE_RECIPES_LIMIT = 50;

/**
 * Recipes with no ingredients or no method (#401), by title. A recipe with
 * neither is left out of the recipe list, so this is where it shows. Reads
 * `recipe_list`, the one place that holds the rule. Fetches one extra row to
 * know if more remain.
 */
export async function listIncompleteRecipes(
  limit: number,
): Promise<{ recipes: IncompleteRecipe[]; hasMore: boolean }> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('recipe_list')
    .select('id, title, missing_ingredients, missing_steps')
    .or('missing_ingredients.eq.true,missing_steps.eq.true')
    .order('title')
    .order('id')
    .limit(limit + 1)
    .overrideTypes<
      { id: string; title: string; missing_ingredients: boolean; missing_steps: boolean }[],
      { merge: false }
    >();
  if (error) throw new Error('load incomplete recipes', { cause: error });
  return {
    recipes: data.slice(0, limit).map((row) => ({
      id: row.id,
      title: row.title,
      missingIngredients: row.missing_ingredients,
      missingSteps: row.missing_steps,
    })),
    hasMore: data.length > limit,
  };
}

export interface UnmatchedWording {
  /** The wording, as the parser read it: lowercase, spaces collapsed. */
  item: string;
  lines: number;
  recipes: number;
  /** One line with this wording. A match on it reaches the rest. */
  lineId: string;
}

export const UNMATCHED_WORDINGS_LIMIT = 50;

/**
 * Wordings not in the catalog yet, the most used first. Fetches one extra row
 * to know if more remain.
 */
export async function listUnmatchedWordings(
  limit: number,
): Promise<{ wordings: UnmatchedWording[]; hasMore: boolean }> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('unmatched_wordings')
    .select('item, lines, recipes, line_id')
    .order('lines', { ascending: false })
    .order('item')
    .limit(limit + 1)
    .overrideTypes<UnmatchedWordingRow[], { merge: false }>();
  if (error) throw new Error('load unmatched wordings', { cause: error });
  return {
    wordings: data.slice(0, limit).map(({ line_id, ...rest }) => ({ ...rest, lineId: line_id })),
    hasMore: data.length > limit,
  };
}

/** One wording's line, as the Fix line sheet needs it. */
export interface WordingLine {
  text: string;
  fixValues: FixFormValues;
}

interface WordingLineRow {
  id: string;
  original_text: string;
  quantity: number | null;
  quantity_max: number | null;
  unit: string | null;
  note: string | null;
}

/**
 * The text and stored reading of the lines that stand for the wordings, by
 * line id, so each row can open the Fix line sheet. A line that cannot be
 * read is left out, and its row has no sheet button.
 */
export async function loadWordingLines(
  lineIds: readonly string[],
): Promise<Map<string, WordingLine>> {
  const lines = new Map<string, WordingLine>();
  if (lineIds.length === 0) return lines;
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('recipe_ingredients')
    .select('id, original_text, quantity, quantity_max, unit, note')
    .in('id', [...lineIds])
    .overrideTypes<WordingLineRow[], { merge: false }>();
  if (error) throw new Error('load wording lines', { cause: error });
  for (const row of data) {
    // A new wording has no ingredient yet, so the field starts empty.
    lines.set(row.id, {
      text: row.original_text,
      fixValues: valuesForLine({ ...row, canonical_name: null }),
    });
  }
  return lines;
}

export interface AttentionListItem {
  id: string;
  kind: AttentionKind;
  summary: string;
  detail: unknown;
  recipe_id: string | null;
  recipe_title: string | null;
  created_at: string;
  resolved_at: string | null;
}

interface RawItem extends Omit<AttentionListItem, 'recipe_title'> {
  recipes: { title: string } | null;
}

const ITEM_SELECT = 'id, kind, summary, detail, recipe_id, created_at, resolved_at, recipes(title)';
export const OPEN_ITEMS_LIMIT = 50;
export const RESOLVED_ITEMS_LIMIT = 20;

function toListItem({ recipes, ...rest }: RawItem): AttentionListItem {
  return { ...rest, recipe_title: recipes?.title ?? null };
}

/** Open items, newest first. Fetches one extra row to know if more remain. */
export async function listOpenItems(): Promise<{ items: AttentionListItem[]; hasMore: boolean }> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('attention_items')
    .select(ITEM_SELECT)
    .is('resolved_at', null)
    .order('created_at', { ascending: false })
    .order('id')
    .limit(OPEN_ITEMS_LIMIT + 1);
  if (error) throw new Error('load open attention items', { cause: error });
  return {
    items: data.slice(0, OPEN_ITEMS_LIMIT).map(toListItem),
    hasMore: data.length > OPEN_ITEMS_LIMIT,
  };
}

/** The most recently resolved items. */
export async function listResolvedItems(): Promise<AttentionListItem[]> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('attention_items')
    .select(ITEM_SELECT)
    .not('resolved_at', 'is', null)
    .order('resolved_at', { ascending: false })
    .order('id')
    .limit(RESOLVED_ITEMS_LIMIT);
  if (error) throw new Error('load resolved attention items', { cause: error });
  return data.map(toListItem);
}

// PostgREST returns at most 1000 rows per request by default.
const NAMES_PAGE = 1000;

/** Every canonical ingredient name, for the search list. */
export async function listIngredientNames(): Promise<string[]> {
  const supabase = await createRecipesClient();
  const names: string[] = [];
  for (let from = 0; ; from += NAMES_PAGE) {
    const { data, error } = await supabase
      .from('canonical_ingredients')
      .select('name')
      .order('name')
      .range(from, from + NAMES_PAGE - 1);
    if (error) throw new Error('load ingredient names', { cause: error });
    for (const row of data) names.push(row.name);
    if (data.length < NAMES_PAGE) return names;
  }
}

/**
 * The household time zone, for showing dates. Null when none is set. A
 * failed read is logged and gives null, so the list still shows, in UTC.
 */
export async function loadHouseholdTimeZone(): Promise<string | null> {
  const supabase = await createPreferencesClient();
  const { data, error } = await supabase
    .from('household_settings')
    .select('timezone')
    .maybeSingle();
  if (error) {
    console.error('load household time zone failed', { code: error.code });
    return null;
  }
  return data?.timezone ?? null;
}

/**
 * The ids of one recipe's lines that need reading (`lines_to_fix`). A flagged
 * line of the recipe that is not in this set is a new wording. It returns
 * `null` when the lookup fails, and logs only the error code, so the recipe
 * page falls back to the single link it had before and never breaks on it.
 */
export async function listLinesToFixIds(recipeId: string): Promise<Set<string> | null> {
  try {
    const supabase = await createRecipesClient();
    const { data, error } = await supabase
      .from('lines_to_fix')
      .select('id')
      .eq('recipe_id', recipeId);
    if (error) {
      console.error('load lines to fix failed', { code: error.code });
      return null;
    }
    return new Set(data.map((row) => row.id).filter((id): id is string => id !== null));
  } catch (error) {
    console.error('load lines to fix failed', {
      name: error instanceof Error ? error.name : 'unknown',
    });
    return null;
  }
}

/**
 * Whether a recipe has an open "may be incomplete" item, which a recipe saved
 * from a preview-only page gets. The recipe page shows its flag while the item
 * is open. It returns false when the lookup fails and logs only the error
 * code, so the recipe page never breaks on it.
 */
export async function hasOpenPartialFlag(recipeId: string): Promise<boolean> {
  try {
    const supabase = await createRecipesClient();
    const { data, error } = await supabase
      .from('attention_items')
      .select('id')
      .eq('recipe_id', recipeId)
      .eq('kind', 'recipe_incomplete')
      .is('resolved_at', null)
      .eq('detail->>reason', PARTIAL_DETAIL_REASON)
      .limit(1);
    if (error) {
      console.error('load incomplete flag failed', { code: error.code });
      return false;
    }
    return data.length > 0;
  } catch (error) {
    console.error('load incomplete flag failed', {
      name: error instanceof Error ? error.name : 'unknown',
    });
    return false;
  }
}
