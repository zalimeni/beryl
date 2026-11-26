// Run ids. Pure.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True for a well-formed run id. The browser makes one per import run. */
export function isRunId(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

/** The ids of every recipe in a list of ids, without repeats, checked. */
export function uniqueIds(values: readonly unknown[]): string[] {
  return [...new Set(values.filter(isRunId))];
}
