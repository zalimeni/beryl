import Link from 'next/link';
import { connectorLastUsed } from '../../lib/connector/status';

/** Where "how to connect" lives in the app. */
export const CONNECT_HELP_HREF = '/settings/connector';

/**
 * Whether Claude is connected, in plain words. Any recorded use counts as
 * connected, whatever its age. With no record, or when the lookup failed,
 * the line claims nothing either way. `lastUsedAt` is the time of the
 * person's last connector request, null for none, or undefined when Beryl
 * could not look it up.
 */
export function ConnectorStatus({
  lastUsedAt,
  now = new Date(),
}: {
  lastUsedAt?: string | null;
  now?: Date;
}) {
  const lastUsed = lastUsedAt === undefined ? null : connectorLastUsed(lastUsedAt, now);
  if (lastUsed !== null) {
    return (
      <p className="hint">
        <span aria-hidden="true">✓</span> Connected to Claude, last used {lastUsed}
      </p>
    );
  }
  return (
    <p className="hint">
      Uses the Beryl connector in Claude. <Link href={CONNECT_HELP_HREF}>How to connect</Link>
    </p>
  );
}
