import { getAttentionSummary } from '../../../lib/attention/summary';
import { CountBadge } from './count-badge';

/**
 * The open count on the To fix tab: recipes with lines to check plus open
 * items, the same number the Import tab shows. It waits for the summary, so put
 * it behind `Suspense`. `getAttentionSummary` is cached for the request and
 * returns null on a failed query, which shows no badge.
 */
export async function ToFixCount() {
  const summary = await getAttentionSummary();
  return <CountBadge count={summary?.badgeCount ?? 0} />;
}
