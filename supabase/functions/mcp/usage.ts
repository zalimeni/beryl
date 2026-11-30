// Record that a person used the connector, for the "Connected to Claude"
// status in the web app. Only a timestamp is stored (connector_touch in the
// database). A failure here must never fail a request: it logs an error code
// and moves on.

/** How often one running copy of the function calls the database per person. */
export const TOUCH_EVERY_MS = 10 * 60_000;
/** After a failed call, how long before this copy tries again. */
const RETRY_AFTER_MS = 60_000;
/** Most people remembered at once. The household is small. */
const MAX_REMEMBERED = 200;

export interface UsageRecorderOptions {
  /** Call connector_touch() as the person who holds this verified token. */
  readonly touch: (token: string) => Promise<void>;
  readonly nowMs: () => number;
  /** Gets an event name and a short code only. Never a token. */
  readonly logError: (event: string, fields: Record<string, unknown>) => void;
}

/**
 * Returns a function to call after a token is verified. It calls the database
 * at most once per person per ten minutes (the SQL function throttles too,
 * across copies), and never throws.
 */
export function createUsageRecorder(
  options: UsageRecorderOptions,
): (token: string, userId: string) => Promise<void> {
  // The time of the next call allowed, by user id.
  const nextAt = new Map<string, number>();

  return async (token, userId) => {
    const now = options.nowMs();
    if (now < (nextAt.get(userId) ?? 0)) return;
    if (nextAt.size >= MAX_REMEMBERED) nextAt.clear();
    nextAt.set(userId, now + TOUCH_EVERY_MS);
    try {
      await options.touch(token);
    } catch (error) {
      nextAt.set(userId, now + RETRY_AFTER_MS);
      const status = (error as { status?: unknown }).status;
      const code = (error as { code?: unknown }).code;
      options.logError('usage_record_failed', {
        status: typeof status === 'number' ? status : null,
        code: typeof code === 'string' ? code : null,
      });
    }
  };
}
