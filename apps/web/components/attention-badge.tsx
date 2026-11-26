import { badgeLabel } from '../lib/attention/plural';
import { getAttentionSummary } from '../lib/attention/summary';

/**
 * The To fix count on the Recipes tab. It is a server component that waits for the
 * attention query, so the navigation puts it behind `Suspense` and the page
 * never waits for it. It shows nothing at zero, and nothing if the query
 * fails (`getAttentionSummary` returns null then and logs by code only).
 */
export async function AttentionBadge() {
  const summary = await getAttentionSummary();
  const count = summary?.badgeCount ?? 0;
  if (count <= 0) return null;
  return (
    <span className="nav-badge">
      {/* The number is for eyes. The hidden words carry it for everyone else. */}
      <span aria-hidden="true">{count}</span>
      <span className="visually-hidden">, {badgeLabel(count)}</span>
    </span>
  );
}
