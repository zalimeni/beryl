import 'server-only';
import { describe, findIngredient, type IngredientRef, type Outcome } from '../attention/mutations';
import { createRecipesClient } from '../recipes/db';
import type { BuyAsKind } from '../recipes/buy-as-overrides';
import type { FoodGroup, ShelfLifeClass } from '../attention/types';

const PG_UNIQUE_VIOLATION = '23505';

/**
 * Add an ingredient to the catalog from the Fix line sheet: the same row as
 * "New ingredient" makes (a lowercase name, a food group, how long it
 * keeps), and optionally how it is bought. Admins and editors may insert
 * into `canonical_ingredients` under row-level security. When the name
 * appeared a moment ago, the existing ingredient is used.
 */
export async function addCatalogIngredient(input: {
  name: string;
  foodGroup: FoodGroup;
  shelfLife: ShelfLifeClass;
  buyAs: BuyAsKind | null;
}): Promise<Outcome<IngredientRef>> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('canonical_ingredients')
    .insert({
      name: input.name,
      food_group: input.foodGroup,
      shelf_life_class: input.shelfLife,
      buy_as: input.buyAs,
    })
    .select('id, name')
    .single();
  if (error?.code === PG_UNIQUE_VIOLATION) {
    const found = await findIngredient(input.name);
    if (found.ok && found.value !== null) return { ok: true, value: found.value };
  }
  if (error) return { ok: false, message: describe(error, 'add ingredient') };
  return { ok: true, value: data };
}
