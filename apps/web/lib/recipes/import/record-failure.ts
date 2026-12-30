import 'server-only';
import { instagramPostOf } from '@beryl/core';
import {
  addCaptionToOpenFailure,
  hasOpenImportFailure,
  recordAttentionItem,
} from '../../attention';
import { captionForDetail } from '../../instagram/caption-detail';
import { instagramFailedItem } from '../../instagram/run';
import { createRecipesClient } from '../db';
import { importFailedItem, safeAddress, shouldRecordImportFailure } from './attention';
import type { ImportOutcome } from './import-recipe';

/**
 * The address on the open To fix item for this post, in whatever form it was
 * stored, or null. Throws when the lookup fails.
 */
async function openPostFailure(code: string): Promise<string | null> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('attention_items')
    .select('detail')
    .eq('kind', 'import_failed')
    .is('resolved_at', null)
    .like('detail->>url', `%instagram.com/%${code}%`)
    .limit(20);
  if (error) throw new Error('look up open post failure', { cause: error });
  for (const { detail } of data) {
    const url = (detail as { url?: unknown } | null)?.url;
    if (typeof url === 'string' && instagramPostOf(url)?.code === code) return url;
  }
  return null;
}

/**
 * Keep a failed link import in To fix, once for each page or Instagram post.
 * True when an item was added. Throws when a lookup fails, so nothing is
 * repeated.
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
  const open = await openPostFailure(instagramPostOf(post.url)?.code ?? '');
  if (open !== null) {
    if (post.caption !== undefined) {
      await addCaptionToOpenFailure(open, captionForDetail(post.caption));
    }
    return false;
  }
  const item = instagramFailedItem(post.url, reason, post.caption);
  await recordAttentionItem({ ...item, summary: message });
  return true;
}
