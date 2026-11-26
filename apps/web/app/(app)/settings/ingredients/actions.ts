'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireRole } from '../../../../lib/auth/session';
import { deleteCatalogEntry } from '../../../../lib/catalog/delete';
import { isEntryId } from '../../../../lib/catalog/ids';
import { parseQuery, queryString } from '../../../../lib/catalog/list';
import { RECIPE_EDITOR_ROLES } from '../../../../lib/recipes/access';

// requireRole is a convenience. The database function checks the role again
// and refuses an entry that anything uses, so a stale page cannot delete one.

const PATH = '/settings/ingredients';

const text = (value: FormDataEntryValue | null): string | undefined =>
  typeof value === 'string' ? value : undefined;

/**
 * Delete one unused catalog entry. The page's search, filter and page come
 * back in hidden fields so the list stays where it was. The outcome goes to
 * the page as `notice` in the address.
 */
export async function deleteEntryAction(formData: FormData): Promise<void> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const query = parseQuery({
    q: text(formData.get('q')),
    unused: text(formData.get('unused')),
    page: text(formData.get('page')),
  });
  const id = formData.get('id');
  const back = queryString(query);
  const join = back === '' ? '?' : `${back}&`;
  if (!isEntryId(id)) redirect(`${PATH}${join}notice=failed`);

  const outcome = await deleteCatalogEntry(id);
  if (outcome === 'deleted') revalidatePath(PATH);
  redirect(`${PATH}${join}notice=${outcome}`);
}
