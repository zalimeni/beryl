import 'server-only';
import { parseIngredientLine, type CatalogEntry } from '@beryl/core';
import { describe, type Outcome } from '../attention/mutations';
import { buildIndex, buildIngredientRows } from '../recipes/build-rows';
import { createRecipesClient } from '../recipes/db';
import { recipeToFormValues } from '../recipes/form-values';
import { saveRecipe } from '../recipes/mutations';
import { getRecipe, loadCatalog } from '../recipes/queries';
import { parseRecipeForm } from '../recipes/validate';
import { headingLine } from './heading';
import { fixLine } from './mutations';
import type { ParsedSheet } from './line-sheet';

type Parsed = Extract<ParsedSheet, { ok: true }>;

const NOT_FOUND = 'That line was not found. It may have been changed or deleted.';

/**
 * Save the sheet for one stored line. The reading is saved and recorded in
 * `parse_corrections` by `fix_ingredient_line`, which also clears the flag and
 * marks the line as fixed. Then the stored line text is rebuilt from the
 * fields, with the item and the buy-as kind. The correction keeps the text the
 * line had before, which is the original for "From the recipe".
 */
export async function saveSheetLine(
  lineId: string,
  parsed: Parsed,
  canonicalId: string | null,
  options: { setBuyAs: boolean },
): Promise<Outcome> {
  const fixed = await fixLine(lineId, parsed.reading, canonicalId);
  if (!fixed.ok) return fixed;

  const supabase = await createRecipesClient();
  const changes: { original_text: string; item: string | null; buy_as?: Parsed['buyAs'] } = {
    original_text: parsed.text,
    item: parseIngredientLine(parsed.text).item,
  };
  if (options.setBuyAs) changes.buy_as = parsed.buyAs;
  const { error } = await supabase.from('recipe_ingredients').update(changes).eq('id', lineId);
  if (error) {
    console.error('rewrite line text failed', { code: error.code });
    return {
      ok: false,
      message: 'The reading was saved, but the line text was not rewritten. Try saving again.',
    };
  }
  return { ok: true, value: undefined };
}

/**
 * Replace one line of a recipe with two, through the same save as the
 * editor, so both lines are read again and the recipe's lines are replaced
 * together. Lines a person fixed keep their reading (see `docs/recipes.md`).
 */
export async function splitLine(lineId: string, first: string, second: string): Promise<Outcome> {
  return replaceLine(lineId, [first, second]);
}

/**
 * Make a stored line a section heading. The line's text becomes a heading
 * line (the parser's own section header handling), and the recipe is saved
 * as a whole, so the lines after it fall under it until the next heading.
 * The heading is not a row: it is the section name of the lines after it.
 */
export async function makeHeading(lineId: string): Promise<Outcome> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('recipe_ingredients')
    .select('original_text')
    .eq('id', lineId)
    .maybeSingle();
  if (error) return { ok: false, message: describe(error, 'load line to make a heading') };
  if (!data) return { ok: false, message: NOT_FOUND };
  const heading = headingLine(data.original_text);
  if (heading === null) {
    return { ok: false, message: 'That line cannot be a heading. Use “Not an ingredient”.' };
  }
  return replaceLine(lineId, [heading]);
}

/** Replace one stored line by these lines of text, through the editor's save. */
async function replaceLine(lineId: string, texts: readonly string[]): Promise<Outcome> {
  const supabase = await createRecipesClient();
  const { data: line, error } = await supabase
    .from('recipe_ingredients')
    .select('recipe_id')
    .eq('id', lineId)
    .maybeSingle();
  if (error) return { ok: false, message: describe(error, 'load line to split') };
  if (!line) return { ok: false, message: NOT_FOUND };

  const found = await getRecipe(line.recipe_id);
  if (!found) return { ok: false, message: NOT_FOUND };
  const { recipe, ingredients } = found;
  const target = ingredients.find((row) => row.id === lineId);
  if (!target) return { ok: false, message: NOT_FOUND };

  // The two parts take the place of the line, in the same section.
  const lines = ingredients.flatMap((row) =>
    row.id === lineId
      ? texts.map((text, i) => ({ ...row, original_text: text, position: row.position + i / 2 }))
      : [row],
  );
  const values = recipeToFormValues(recipe, ingredients, lines);
  const checked = parseRecipeForm(values);
  if (!checked.ok)
    return { ok: false, message: 'That recipe could not be saved. Open it and save it once.' };

  const index = buildIndex(await loadCatalog());
  const rows = buildIngredientRows(checked.data.ingredients, index, checked.data.buyAs ?? []);
  const saved = await saveRecipe(recipe.id, checked.data, rows);
  if (!saved.ok) return { ok: false, message: saved.message };
  return { ok: true, value: undefined };
}

/** Catalog entries as the pills need them. */
export async function loadPillCatalog(): Promise<CatalogEntry[]> {
  return loadCatalog();
}

/**
 * What the sheet shows about a stored line besides its fields: the text it
 * had when it was first read, for "From the recipe" (the earliest correction's
 * text, or the stored text when there is none), and its buy-as kind.
 */
export async function loadLineExtras(
  lineId: string,
  stored: string,
): Promise<{ original: string; buyAs: string | null }> {
  const supabase = await createRecipesClient();
  const [correction, line] = await Promise.all([
    supabase
      .from('parse_corrections')
      .select('original_text')
      .eq('recipe_ingredient_id', lineId)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle(),
    supabase.from('recipe_ingredients').select('buy_as').eq('id', lineId).maybeSingle(),
  ]);
  if (correction.error || line.error) {
    console.error('load line extras failed', {
      code: correction.error?.code ?? line.error?.code,
    });
  }
  return {
    original: correction.data?.original_text ?? stored,
    buyAs: line.data?.buy_as ?? null,
  };
}
