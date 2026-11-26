import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../supabase/database.types';
import { IMAGE_BUCKET } from '../recipes/images/paths';

type Client = SupabaseClient<Database>;

const PAGE = 100;
// A guard against a loop that never ends. A household has far fewer recipes.
const MAX_FOLDERS = 5000;

/**
 * Delete every file in the recipe-images bucket through the Storage API, as
 * the signed-in admin (the delete policy allows admin and editor). Files sit
 * in one folder for each recipe id. Run it after the database step, when
 * no recipe row is left to name them, so it lists the bucket. Returns false
 * when a call failed; a leftover file is private and costs a little space.
 */
export async function removeAllRecipePictures(supabase: Client): Promise<boolean> {
  const bucket = supabase.storage.from(IMAGE_BUCKET);
  const folders: string[] = [];
  for (let offset = 0; folders.length < MAX_FOLDERS; offset += PAGE) {
    const { data, error } = await bucket.list('', { limit: PAGE, offset });
    if (error) {
      console.error('reset picture folder list failed');
      return false;
    }
    folders.push(...data.map((entry) => entry.name));
    if (data.length < PAGE) break;
  }

  let ok = true;
  for (const folder of folders) {
    const { data, error } = await bucket.list(folder, { limit: PAGE });
    if (error) {
      console.error('reset picture list failed');
      ok = false;
      continue;
    }
    if (data.length === 0) continue;
    const removed = await bucket.remove(data.map((file) => `${folder}/${file.name}`));
    if (removed.error) {
      console.error('reset picture remove failed');
      ok = false;
    }
  }
  return ok;
}
