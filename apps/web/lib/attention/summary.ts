import 'server-only';
import { cache } from 'react';
import type { AttentionSummaryRow } from './types';
import { createRecipesClient } from '../recipes/db';
import { toAttentionSummary, type AttentionSummary } from './plural';

/**
 * The counts for the navigation badge and the top of the needs-attention
 * list. Cached for one request, so the header and the page share one query.
 *
 * It never throws. A failed query returns null and is logged by code only,
 * so a problem with the counts cannot break the page around them. Callers
 * show no badge for null.
 */
export const getAttentionSummary = cache(async (): Promise<AttentionSummary | null> => {
  try {
    const supabase = await createRecipesClient();
    const { data, error } = await supabase
      .from('attention_summary')
      .select(
        'recipes_with_flagged_lines, flagged_lines, open_items, unmatched_wordings, recipes_with_lines_to_fix, recipes_missing_parts, recipes_needing_check',
      )
      .maybeSingle<AttentionSummaryRow>();
    if (error) {
      console.error('load attention summary failed', { code: error.code });
      return null;
    }
    return data ? toAttentionSummary(data) : null;
  } catch (error) {
    console.error('load attention summary failed', {
      name: error instanceof Error ? error.name : 'unknown',
    });
    return null;
  }
});
