'use server';

import { loadHouseholdTimeZone } from '../../../lib/attention/queries';
import { formatDate } from '../../../lib/attention/dates';
import { requireRole } from '../../../lib/auth/session';
import { RECIPE_EDITOR_ROLES } from '../../../lib/recipes/access';
import { isUuid } from '../../../lib/recipes/queries';
import { getRecipeSource } from '../../../lib/recipe-sources/queries';
import { SOURCE_KIND_LABELS, type SourceKind } from '../../../lib/recipe-sources/kinds';

export type SourceDataResult =
  | {
      readonly status: 'ok';
      readonly kind: SourceKind;
      readonly kindLabel: string;
      readonly url: string | null;
      /** The capture date, in the household time zone. */
      readonly captured: string;
      /** Plain text or minimal Markdown. Untrusted: the sheet shows it as text. */
      readonly content: string;
    }
  | { readonly status: 'none' }
  | { readonly status: 'error'; readonly message: string };

/**
 * Load the source data of one recipe, when the Source data sheet opens. The
 * content stays out of the recipe page, so every view of a recipe stays small.
 * The role is checked here, and row-level security guards the row.
 */
export async function loadSourceDataAction(recipeId: string): Promise<SourceDataResult> {
  await requireRole(RECIPE_EDITOR_ROLES);
  if (typeof recipeId !== 'string' || !isUuid(recipeId)) return { status: 'none' };
  try {
    const [source, timeZone] = await Promise.all([
      getRecipeSource(recipeId),
      loadHouseholdTimeZone(),
    ]);
    if (source === null) return { status: 'none' };
    return {
      status: 'ok',
      kind: source.kind,
      kindLabel: SOURCE_KIND_LABELS[source.kind],
      url: source.url,
      captured: formatDate(source.capturedAt, timeZone),
      content: source.content,
    };
  } catch {
    console.error('load source data failed');
    return { status: 'error', message: 'The source data could not be loaded. Try again.' };
  }
}
