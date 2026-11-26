import { getViewer } from '../../../../lib/auth/session';
import { canManageRecipes } from '../../../../lib/recipes/access';
import { loadVocabulary } from '../../../../lib/recipes/suggestions';

/**
 * The words, tags, and courses the recipe search can suggest, as JSON. The
 * search box fetches it once and ranks it as the person types. Only those
 * who may use the recipe pages get it, and the answer is kept by the
 * browser, not shared, for a minute.
 */
export async function GET(): Promise<Response> {
  const viewer = await getViewer();
  if (viewer.kind !== 'member' || !canManageRecipes(viewer.role)) {
    return Response.json(
      { error: 'Not allowed' },
      { status: viewer.kind === 'signed-out' ? 401 : 403 },
    );
  }
  const vocabulary = await loadVocabulary();
  return Response.json(vocabulary, { headers: { 'Cache-Control': 'private, max-age=60' } });
}

export const dynamic = 'force-dynamic';
