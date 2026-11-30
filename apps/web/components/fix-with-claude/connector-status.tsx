import Link from 'next/link';
import { connectorStatus } from '../../lib/connector/status';

/** Where "how to connect" lives in the app. */
export const CONNECT_HELP_HREF = '/settings/connector';

/**
 * Whether Claude is connected, in plain words. `lastUsedAt` is the time of
 * the person's last connector request, null for never, or undefined when
 * Beryl could not look it up.
 */
export function ConnectorStatus({
  lastUsedAt,
  now = new Date(),
}: {
  lastUsedAt?: string | null;
  now?: Date;
}) {
  if (lastUsedAt === undefined) {
    return (
      <p className="hint">
        Needs the Beryl connector in Claude. <Link href={CONNECT_HELP_HREF}>How to connect</Link>
      </p>
    );
  }
  const status = connectorStatus(lastUsedAt, now);
  if (status.connected) {
    return (
      <p className="hint">
        <span aria-hidden="true">✓</span> Connected to Claude
        {status.lastUsed === null ? null : <>, last used {status.lastUsed}</>}
      </p>
    );
  }
  return (
    <p className="hint">
      Not connected to Claude yet. <Link href={CONNECT_HELP_HREF}>How to connect</Link>
    </p>
  );
}
