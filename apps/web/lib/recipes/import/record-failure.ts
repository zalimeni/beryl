import 'server-only';
import { instagramPostOf, isBetterPostReason } from '@beryl/core';
import { hasOpenImportFailure, recordAttentionItem } from '../../attention';
import { captionForDetail } from '../../instagram/caption-detail';
import { instagramFailedItem } from '../../instagram/run';
import type { Json } from '../../supabase/database.types';
import { createRecipesClient } from '../db';
import { importFailedItem, safeAddress, shouldRecordImportFailure } from './attention';
import type { ImportOutcome } from './import-recipe';

interface OpenItem {
  id: string;
  detail: Record<string, unknown> & { url: string };
}

/**
 * The open To fix item for this post, in whatever form its address was stored,
 * or null. One with a caption comes first, then the newest, as in
 * `recipes_record_failure`. Throws when the lookup fails.
 */
async function openPostFailure(code: string): Promise<OpenItem | null> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('attention_items')
    .select('id, detail')
    .eq('kind', 'import_failed')
    .is('resolved_at', null)
    .like('detail->>url', `%instagram.com/%${code}%`)
    .order('created_at', { ascending: false })
    .limit(20);
  if (error) throw new Error('look up open post failure', { cause: error });
  const same = (data as OpenItem[]).filter(
    ({ detail }) => typeof detail?.url === 'string' && instagramPostOf(detail.url)?.code === code,
  );
  return same.find(({ detail }) => 'caption' in detail) ?? same[0] ?? null;
}

/**
 * Bring an open item up to date: the post's one address, a caption it lacks,
 * and the reason and summary together when the new ones are better. True when
 * it changed.
 */
async function updateOpenItem(
  { id, detail }: OpenItem,
  next: { reason: string; summary: string; caption: string },
): Promise<boolean> {
  const better = isBetterPostReason(
    {
      reason: typeof detail.reason === 'string' ? detail.reason : '',
      hasCaption: 'caption' in detail,
      hasSource: 'source' in detail,
    },
    { reason: next.reason, hasCaption: next.caption !== '' },
  );
  const url = instagramPostOf(detail.url)?.url ?? detail.url;
  const addsCaption = next.caption !== '' && !('caption' in detail);
  if (!better && !addsCaption && url === detail.url) return false;
  const supabase = await createRecipesClient();
  const { error } = await supabase
    .from('attention_items')
    .update({
      ...(better ? { summary: next.summary } : {}),
      detail: {
        ...detail,
        url,
        ...(addsCaption ? { caption: next.caption } : {}),
        ...(better ? { reason: next.reason } : {}),
      } as Json,
    })
    .eq('id', id);
  if (error) throw new Error('update open post failure', { cause: error });
  return true;
}

/**
 * Keep a failed link import in To fix, once for each page or Instagram post.
 * True when the list changed. Throws when the database refuses a lookup or an
 * update, so nothing is repeated.
 */
export async function recordFailedImport(
  typedUrl: string,
  outcome: Extract<ImportOutcome, { ok: false }>,
): Promise<boolean> {
  const { reason, noRecipe, message, post } = outcome;
  if (!shouldRecordImportFailure(reason, noRecipe)) return false;
  if (post === undefined) {
    if (await hasOpenImportFailure(safeAddress(typedUrl))) return false;
    await recordAttentionItem(importFailedItem(typedUrl, reason, noRecipe));
    return true;
  }
  const code = instagramPostOf(post.url)?.code;
  if (code === undefined) {
    // A share link behind the sign-in wall: there is no post to match on.
    if (await hasOpenImportFailure(post.url)) return false;
  } else {
    const open = await openPostFailure(code);
    if (open !== null) {
      const caption = post.caption === undefined ? '' : captionForDetail(post.caption);
      return updateOpenItem(open, { reason, summary: message, caption });
    }
  }
  const item = instagramFailedItem(post.url, reason, post.caption);
  await recordAttentionItem({ ...item, summary: message });
  return true;
}
