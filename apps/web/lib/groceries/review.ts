import 'server-only';
import {
  markMadeInRecipe,
  type GroceryBuyAs,
  type OpenLineWithText,
  type RecipeLineInput,
  type RecipeParts,
} from '@beryl/core';
import { createGroceriesClient } from './db';
import type { CatalogSave } from './review-input';

export interface ReviewRecipe {
  id: string;
  title: string;
}

export interface ReviewData {
  /** The recipes that exist, in the order asked. */
  recipes: ReviewRecipe[];
  lines: RecipeLineInput[];
  /** Beryl's own open lines: pending, claimed, on_list. */
  openLines: OpenLineWithText[];
}

const OPEN_STATES = ['pending', 'claimed', 'on_list'] as const;

/**
 * The recipe lines with their catalog ingredient and its kind, and the open
 * Beryl lines (#22). Read fresh on every call: the page loads it, and the send
 * loads it again, so a send by another member or a phone claim in between is
 * seen. Throws on a database error.
 */
export async function loadReview(recipeIds: readonly string[]): Promise<ReviewData> {
  const supabase = await createGroceriesClient();
  const [recipes, ingredients, open, components] = await Promise.all([
    supabase
      .from('recipes')
      .select('id, title, steps')
      .in('id', [...recipeIds]),
    supabase
      .from('recipe_ingredients')
      .select(
        'id, recipe_id, position, section, canonical_ingredient_id, item, original_text, quantity, quantity_max, unit, buy_as, needs_review, canonical_ingredients(name, buy_as)',
      )
      .in('recipe_id', [...recipeIds])
      // A line marked "Not an ingredient" is text on the recipe, not a thing to buy.
      .eq('kind', 'ingredient')
      .order('position'),
    supabase
      .from('grocery_queue')
      .select('id, status, canonical_ingredient_id, item_norm, buy_as, amounts, amount_text')
      .in('status', [...OPEN_STATES])
      .order('created_at'),
    // Titles of component recipes: a line may name one that the method links.
    supabase.from('recipes').select('id, title').contains('courses', ['component']),
  ]);
  for (const [name, result] of [
    ['recipes', recipes],
    ['recipe lines', ingredients],
    ['open lines', open],
    ['component recipes', components],
  ] as const) {
    if (result.error) throw new Error(`load review ${name}`, { cause: result.error });
  }

  const found = new Map((recipes.data ?? []).map((r) => [r.id, r.title]));
  const ordered = recipeIds
    .filter((id) => found.has(id))
    .map((id) => ({ id, title: found.get(id) as string }));
  const rank = new Map(ordered.map((r, i) => [r.id, i]));

  const ownLines = (ingredients.data ?? [])
    .filter((row) => rank.has(row.recipe_id))
    .sort(
      (a, b) =>
        (rank.get(a.recipe_id) ?? 0) - (rank.get(b.recipe_id) ?? 0) || a.position - b.position,
    )
    .map((row): RecipeLineInput => ({
      recipeId: row.recipe_id,
      recipeTitle: found.get(row.recipe_id) as string,
      position: row.position,
      canonicalIngredientId: row.canonical_ingredient_id,
      ingredientName: row.canonical_ingredients?.name ?? null,
      item: row.item,
      originalText: row.original_text,
      quantity: row.quantity,
      quantityMax: row.quantity_max,
      unit: row.unit,
      buyAs: row.canonical_ingredients?.buy_as ?? null,
      lineBuyAs: row.buy_as,
      reviewReason: null,
      flagged: row.needs_review,
      lineId: row.id,
    }));

  // Lines that name a part made in the recipe are worked out here, not stored.
  const parts = new Map<string, RecipeParts>(
    (recipes.data ?? []).map((r) => [
      r.id,
      {
        sectionNames: (ingredients.data ?? [])
          .filter((row) => row.recipe_id === r.id)
          .map((row) => row.section),
        steps: r.steps,
      },
    ]),
  );
  const lines = markMadeInRecipe(ownLines, parts, components.data ?? []);

  const openLines: OpenLineWithText[] = (open.data ?? [])
    .filter(
      (row) => row.status === 'pending' || row.status === 'claimed' || row.status === 'on_list',
    )
    .map((row) => ({
      id: row.id,
      status: row.status as 'pending' | 'claimed' | 'on_list',
      canonicalIngredientId: row.canonical_ingredient_id,
      itemNorm: row.item_norm,
      buyAs: row.buy_as,
      amounts: row.amounts,
      amountText: row.amount_text,
    }));

  return { recipes: ordered, lines, openLines };
}

/**
 * Save the kinds that the person picked under "Not sure" to the catalog.
 * Only a row with no kind yet changes, so a kind that someone set in the
 * meantime stays. Admins and editors may update `canonical_ingredients`
 * under RLS. Returns how many rows were saved. Throws on a database error.
 */
export async function saveCatalogKinds(saves: readonly CatalogSave[]): Promise<number> {
  if (saves.length === 0) return 0;
  const supabase = await createGroceriesClient();
  let saved = 0;
  for (const s of saves) {
    const { data, error } = await supabase
      .from('canonical_ingredients')
      .update({ buy_as: s.kind })
      .eq('id', s.canonicalIngredientId)
      .is('buy_as', null)
      .select('id');
    if (error) throw new Error('save catalog kind', { cause: error });
    saved += data.length;
  }
  return saved;
}

/**
 * Set the kind on a catalog ingredient, replacing any kind it has: "Buy as…
 * Always" and "Have it" in the review step. Admins and editors may update
 * `canonical_ingredients` under RLS. Returns false when no row matched.
 * Throws on a database error.
 */
export async function setCatalogKind(
  canonicalIngredientId: string,
  kind: GroceryBuyAs,
): Promise<boolean> {
  const supabase = await createGroceriesClient();
  const { data, error } = await supabase
    .from('canonical_ingredients')
    .update({ buy_as: kind })
    .eq('id', canonicalIngredientId)
    .select('id');
  if (error) throw new Error('set catalog kind', { cause: error });
  return data.length > 0;
}

/**
 * Set the buy-as override (#304) on lines of one recipe: "Buy as… Just this
 * recipe". Each line must still read as the text the page saw, so a page that
 * is out of date cannot change a different line. Admins and editors may
 * update `recipe_ingredients` under RLS. A null kind clears the override.
 * Returns how many lines changed.
 * Throws on a database error.
 */
export async function setLineKinds(
  recipeId: string,
  lines: readonly { position: number; originalText: string }[],
  kind: GroceryBuyAs | null,
): Promise<number> {
  const supabase = await createGroceriesClient();
  let changed = 0;
  for (const line of lines) {
    const { data, error } = await supabase
      .from('recipe_ingredients')
      .update({ buy_as: kind })
      .eq('recipe_id', recipeId)
      .eq('position', line.position)
      .eq('original_text', line.originalText)
      .select('id');
    if (error) throw new Error('set line kind', { cause: error });
    changed += data.length;
  }
  return changed;
}
