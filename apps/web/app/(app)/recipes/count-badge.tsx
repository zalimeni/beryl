import { badgeLabel } from '../../../lib/attention/plural';

/**
 * The open count on a tab. It shows nothing at zero. The number is for eyes,
 * and the hidden words carry it for everyone else, so it is never colour alone.
 */
export function CountBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="recipe-tab-badge">
      <span aria-hidden="true">{count}</span>
      <span className="visually-hidden">, {badgeLabel(count)}</span>
    </span>
  );
}
