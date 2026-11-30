import 'server-only';
import { createRecipesClient, describeDbError } from '../recipes/db';
import type { MutationResult } from '../recipes/mutations';
import { hashShareToken, newShareToken } from './token';

/**
 * Make a share link for a recipe, replacing its active link if it has one.
 * Returns the token, which the caller shows once. The database gets the hash
 * only. The database checks the role: only admin and editor may share.
 */
export async function createShareLink(recipeId: string): Promise<MutationResult<string>> {
  const token = newShareToken();
  const supabase = await createRecipesClient();
  const { error } = await supabase.rpc('create_recipe_share_link', {
    recipe: recipeId,
    token_hash: hashShareToken(token),
  });
  if (error) return { ok: false, message: describeDbError(error, 'create share link') };
  return { ok: true, value: token };
}

/** Stop sharing a recipe. It takes effect at once. */
export async function stopSharing(recipeId: string): Promise<MutationResult> {
  const supabase = await createRecipesClient();
  const { error } = await supabase.rpc('revoke_recipe_share_link', { recipe: recipeId });
  if (error) return { ok: false, message: describeDbError(error, 'stop sharing') };
  return { ok: true, value: undefined };
}

/** Whether the recipe has an active link. A failed read counts as not shared. */
export async function isShared(recipeId: string): Promise<boolean> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('recipe_share_links')
    .select('id')
    .eq('recipe_id', recipeId)
    .is('revoked_at', null)
    .limit(1);
  if (error) {
    console.error('read share status failed', { code: error.code });
    return false;
  }
  return data.length > 0;
}
