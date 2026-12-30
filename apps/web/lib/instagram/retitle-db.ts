import 'server-only';
import { createRecipesClient } from '../recipes/db';
import { selectRetitles, type RetitleRow } from './retitle';

/** Titles changed in one press. A second press does the rest. */
export const RETITLE_LIMIT = 300;

/** Rows read per request. The server caps one request at 1,000. */
const PAGE = 500;

/** The unreviewed, unedited recipes that came from an Instagram post, with the stored caption. */
async function loadRows(): Promise<RetitleRow[]> {
  const supabase = await createRecipesClient();
  const rows: RetitleRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('recipe_sources')
      .select('recipe_id, content, recipes!inner(title, reviewed_at, edited_at)')
      .eq('source_kind', 'instagram')
      .is('recipes.reviewed_at', null)
      .is('recipes.edited_at', null)
      .order('recipe_id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error('load instagram sources', { cause: error });
    for (const row of data) {
      const recipe = row.recipes;
      if (recipe === null || Array.isArray(recipe)) continue;
      rows.push({
        id: row.recipe_id,
        title: recipe.title,
        reviewedAt: recipe.reviewed_at,
        content: row.content,
      });
    }
    if (data.length < PAGE) return rows;
  }
}

/**
 * Set the title of each Instagram recipe whose title is still the one the old
 * reader gave (see `selectRetitles`). Runs as the signed-in member, so
 * row-level security decides which rows can change. Only `title` is written,
 * so `reviewed_at` stays null. Each write checks the title, `reviewed_at`,
 * and `edited_at` again, so a recipe changed in between is skipped. Writes at most `RETITLE_LIMIT`. Gives the number written and whether more are left.
 */
export async function rereadInstagramTitles(): Promise<{ changed: number; capped: boolean }> {
  const all = selectRetitles(await loadRows());
  const changes = all.slice(0, RETITLE_LIMIT);
  const supabase = await createRecipesClient();
  let changed = 0;
  for (const change of changes) {
    const { data, error } = await supabase
      .from('recipes')
      .update({ title: change.to })
      .eq('id', change.id)
      .eq('title', change.from)
      .is('reviewed_at', null)
      .is('edited_at', null)
      .select('id');
    if (error) throw new Error('retitle instagram recipe', { cause: error });
    changed += data.length;
  }
  return { changed, capped: all.length > RETITLE_LIMIT };
}
