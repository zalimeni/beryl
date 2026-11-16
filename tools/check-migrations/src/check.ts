/** Maps a migration file name to an id of its content (a git blob id). */
export type MigrationSet = Readonly<Record<string, string>>;

export const MIGRATION_NAME = /^(\d{14})_[a-z0-9_]+\.sql$/;
export const MAX_FUTURE_MS = 24 * 60 * 60 * 1000;

/** Reads a 14-digit UTC stamp as epoch milliseconds, or NaN if it is not a real date. */
export function stampToMs(stamp: string): number {
  const [, y, mo, d, h, mi, s] = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(stamp) ?? [];
  if (!y) return NaN;
  const date = new Date(Date.UTC(+y, +mo! - 1, +d!, +h!, +mi!, +s!));
  // Reject overflow such as month 13 or day 32, which Date rolls over.
  return date.toISOString().slice(0, 4) === y &&
    date.getUTCMonth() === +mo! - 1 &&
    date.getUTCDate() === +d!
    ? date.getTime()
    : NaN;
}

/** Returns one message per problem. An empty list means the migrations pass. */
export function checkMigrations(base: MigrationSet, head: MigrationSet, now: Date): string[] {
  const problems: string[] = [];
  const baseNames = Object.keys(base).sort();
  const lastBase = baseNames.at(-1);

  for (const name of baseNames) {
    if (!(name in head)) {
      problems.push(
        `${name} is on the base branch but is missing here. Merged migrations must never be deleted or renamed.`,
      );
    } else if (head[name] !== base[name]) {
      problems.push(
        `${name} is on the base branch but its content changed. Merged migrations must never be edited. Add a new migration instead.`,
      );
    }
  }

  for (const name of Object.keys(head).sort()) {
    if (name in base) continue;
    const match = MIGRATION_NAME.exec(name);
    if (!match) {
      problems.push(`${name} does not match <YYYYMMDDHHMMSS>_<snake_case_description>.sql.`);
      continue;
    }
    if (lastBase !== undefined && name <= lastBase) {
      problems.push(
        `${name} does not sort after ${lastBase}, the last migration on the base branch. Use the last stamp plus one second.`,
      );
    }
    const ms = stampToMs(match[1]!);
    if (Number.isNaN(ms)) {
      problems.push(`${name} has a stamp that is not a valid UTC date and time.`);
    } else if (ms > now.getTime() + MAX_FUTURE_MS) {
      problems.push(
        `${name} has a stamp more than 24 hours in the future. Name it with: date -u +%Y%m%d%H%M%S`,
      );
    }
  }
  return problems;
}
