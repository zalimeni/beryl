// Catalog entry ids. Pure.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True for a well-formed catalog entry id. */
export function isEntryId(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

/** The notices the page can show after a delete, from the address. */
export const NOTICES = ['deleted', 'in-use', 'gone', 'not-allowed', 'failed'] as const;
export type Notice = (typeof NOTICES)[number];

export function parseNotice(value: unknown): Notice | null {
  return NOTICES.find((notice) => notice === value) ?? null;
}
