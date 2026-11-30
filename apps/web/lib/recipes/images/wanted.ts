import 'server-only';
import type { createRecipesClient } from '../db';
import { fetchPictureFromLink, type LinkDeps } from './replace';

// A share that replaced an untouched recipe with no picture sets
// recipes.picture_wanted_at (issue #432). The Edge Function cannot store a
// picture, so the web app does it when an editor or admin opens the recipe.

type Client = Awaited<ReturnType<typeof createRecipesClient>>;

/** What the recipe page already loaded about the recipe. */
export interface PictureWish {
  id: string;
  picture_wanted_at: string | null;
}

/**
 * Try once to fetch the picture the recipe wants, from its source page, the
 * same way Replace picture does (only when there is still none). Best effort:
 * never throws, and the page never waits on a failure.
 *
 * The flag is cleared first, in one update that must match a row still
 * flagged. That claims the attempt, so two page views do not both fetch, and
 * a failure or a crash never leaves a flag that retries on every view. A
 * picture that cannot be fetched simply stays missing; Replace picture on the
 * edit page is still there.
 *
 * Returns true when a picture was stored.
 */
export async function fulfilPictureWanted(
  supabase: Client,
  recipe: PictureWish,
  deps?: LinkDeps,
): Promise<boolean> {
  if (recipe.picture_wanted_at === null) return false;
  try {
    const { data, error } = await supabase
      .from('recipes')
      .update({ picture_wanted_at: null })
      .eq('id', recipe.id)
      .not('picture_wanted_at', 'is', null)
      .select('id');
    if (error) {
      console.error('picture wanted claim failed', { code: error.code });
      return false;
    }
    // Someone else claimed it, or the recipe is gone.
    if (!data || data.length === 0) return false;
    const outcome = await fetchPictureFromLink(supabase, recipe.id, deps, { onlyIfNone: true });
    return outcome.ok;
  } catch {
    console.error('picture wanted attempt failed');
    return false;
  }
}
