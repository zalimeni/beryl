// GENERATED from packages/core/src/recipe-import/duration.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// Times from schema.org: ISO 8601 durations such as "PT1H30M".

/** The editor accepts up to 7 days. Anything longer is treated as nonsense. */
export const MAX_MINUTES = 10_080;

const NUMBER = '(\\d+(?:[.,]\\d+)?)';
const DURATION = new RegExp(
  `^P(?:${NUMBER}W)?(?:${NUMBER}D)?(?:T(?:${NUMBER}H)?(?:${NUMBER}M)?(?:${NUMBER}S)?)?$`,
  'i',
);

/**
 * Read an ISO 8601 duration as whole minutes. Weeks, days, hours, minutes, and
 * seconds are supported. Years and months are not, because their length varies.
 * Returns null for anything else: empty values, plain numbers, "15 minutes",
 * negative values, a lone "P" or "PT", and anything over 7 days.
 */
export function parseIsoDuration(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (/T$/i.test(text)) return null;
  const match = DURATION.exec(text);
  if (!match) return null;
  const parts = match.slice(1).map((part) => (part === undefined ? null : toNumber(part)));
  if (parts.every((part) => part === null)) return null;
  const [weeks, days, hours, minutes, seconds] = parts.map((part) => part ?? 0) as [
    number,
    number,
    number,
    number,
    number,
  ];
  const total = Math.round(weeks * 10_080 + days * 1440 + hours * 60 + minutes + seconds / 60);
  return total > MAX_MINUTES ? null : total;
}

function toNumber(text: string): number {
  return Number(text.replace(',', '.'));
}

export interface ActiveMinutes {
  activeMinutes: number | null;
  warnings: string[];
}

/**
 * The editor's active minutes from a page's three times.
 *
 * Sites do not say which part of a recipe is hands-on and which part is
 * waiting. So active time is prep plus cook time. When only a total time is
 * given, the total is used. This errs on the strict side: it may count
 * baking or resting as active. The person corrects it in the editor.
 * Unattended time is left empty.
 *
 * A time that is zero counts as missing, since sites often write "PT0M".
 */
export function activeMinutesFrom(times: {
  prep?: unknown;
  cook?: unknown;
  total?: unknown;
}): ActiveMinutes {
  const given = [times.prep, times.cook, times.total].filter(
    (value) => value !== undefined && value !== null && value !== '',
  );
  const prep = parseIsoDuration(times.prep) ?? 0;
  const cook = parseIsoDuration(times.cook) ?? 0;
  const total = parseIsoDuration(times.total) ?? 0;
  const warnings: string[] = [];

  const readable = [times.prep, times.cook, times.total].filter(
    (value) => parseIsoDuration(value) !== null,
  ).length;
  if (given.length > readable) {
    warnings.push('A time on the page could not be read.');
  }

  if (prep > 0 || cook > 0) {
    const sum = prep + cook;
    if (sum > MAX_MINUTES) {
      return {
        activeMinutes: null,
        warnings: [...warnings, 'The times on the page are too long.'],
      };
    }
    return { activeMinutes: sum, warnings };
  }
  if (total > 0) {
    warnings.push('Only a total time was found. It is used as active time.');
    return { activeMinutes: total, warnings };
  }
  if (warnings.length === 0) warnings.push('No times found on the page.');
  return { activeMinutes: null, warnings };
}
