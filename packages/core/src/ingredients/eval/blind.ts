import { accuracy, flagStats, type LineOutcome, type SetOutcome } from './evaluate';
import { formatTable } from './report';
import { itemKey } from './score';

/*
 * The summary for blind sets. It prints counts only. It never prints a raw
 * line, a parsed value, or an id, so reading it does not turn the set into a
 * design set. Failure classes come from a closed list below.
 */

const pct = (part: number, whole: number): string =>
  whole === 0 ? 'n/a' : `${((100 * part) / whole).toFixed(1)}%`;

const PREPARATION_WORDS: ReadonlySet<string> = new Set([
  'chopped',
  'minced',
  'diced',
  'sliced',
  'grated',
  'shredded',
  'crushed',
  'peeled',
  'melted',
  'softened',
  'beaten',
  'cooked',
  'drained',
  'rinsed',
  'trimmed',
  'halved',
  'quartered',
  'cubed',
  'julienned',
  'mashed',
  'toasted',
  'sifted',
  'divided',
  'thawed',
  'seeded',
  'cored',
  'crumbled',
  'zested',
  'juiced',
  'packed',
]);

const SIZE_WORDS: ReadonlySet<string> = new Set([
  'small',
  'medium',
  'large',
  'extra',
  'jumbo',
  'big',
]);

const words = (item: string | null): string[] => (itemKey(item) ?? '').split(' ').filter(Boolean);

/** Which closed-list class an item difference falls into. */
function itemClass(want: string | null, got: string | null): string {
  if (want === null || got === null) return 'item: missing or invented';
  const wantWords = words(want);
  const gotWords = words(got);
  const extra = gotWords.filter((w) => !wantWords.includes(w));
  const lost = wantWords.filter((w) => !gotWords.includes(w));
  if (extra.length > 0 && lost.length === 0) {
    if (extra.every((w) => /\d/.test(w))) return 'item: amount left in item';
    if (extra.every((w) => PREPARATION_WORDS.has(w))) return 'item: preparation word left in item';
    if (extra.every((w) => SIZE_WORDS.has(w))) return 'item: size word left in item';
    return 'item: extra words left in item';
  }
  if (extra.length === 0 && lost.length > 0) return 'item: words lost from item';
  return 'item: different words';
}

/** Every closed-list failure class of one wrong line. A line can have several. */
export function failureClasses(o: LineOutcome): string[] {
  if (o.result.line) return [];
  const { fixture, parsed, result } = o;
  const classes: string[] = [];
  const expectedHeader = fixture.shape === 'header';
  if (parsed.isSectionHeader !== expectedHeader) {
    classes.push(expectedHeader ? 'header: not recognised' : 'header: false header');
    return classes;
  }
  if (!result.quantity) {
    const wantNone = fixture.quantity === null;
    const gotNone = parsed.quantity === null;
    const wantRange = Array.isArray(fixture.quantity);
    const gotRange = parsed.quantityMax !== null;
    classes.push(
      wantNone
        ? 'quantity: expected none, got a number'
        : gotNone
          ? 'quantity: expected a number, got none'
          : wantRange !== gotRange
            ? 'quantity: range and single number mixed up'
            : 'quantity: different number',
    );
  }
  if (!result.unit) {
    classes.push(
      fixture.unit === null
        ? 'unit: expected none, got a unit'
        : parsed.unit === null
          ? 'unit: expected a unit, got none'
          : 'unit: different unit',
    );
  }
  if (!result.item) classes.push(itemClass(fixture.item, parsed.item));
  return classes;
}

function lineRow(label: string, outcomes: readonly LineOutcome[]): string[] {
  const a = accuracy(outcomes);
  const f = flagStats(outcomes);
  return [
    label,
    String(a.total),
    pct(a.line, a.total),
    `${f.flagged} (${pct(f.flagged, f.total)})`,
    String(f.wrong),
    String(f.caught),
    String(f.slipped),
    `${pct(f.autoAcceptedRight, f.autoAccepted)} (${f.autoAcceptedRight}/${f.autoAccepted})`,
  ];
}

const SOURCE_HEADERS = [
  'Group',
  'Lines',
  'Line',
  'Flagged',
  'Wrong',
  'Caught',
  'Slipped',
  'Auto-accepted right',
];

function groupBy(
  outcomes: readonly LineOutcome[],
  key: (o: LineOutcome) => string,
): Map<string, LineOutcome[]> {
  const map = new Map<string, LineOutcome[]>();
  for (const o of outcomes) map.set(key(o), [...(map.get(key(o)) ?? []), o]);
  return map;
}

const countMap = (items: readonly string[]): [string, number][] => {
  const map = new Map<string, number>();
  for (const item of items) map.set(item, (map.get(item) ?? 0) + 1);
  return [...map].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
};

/** True when the set carries source categories, so this summary applies. */
export const hasSourceCategories = (outcomes: readonly LineOutcome[]): boolean =>
  outcomes.some((o) => o.fixture.source !== undefined);

/** Aggregate tables for a blind set. Counts only. */
export function renderBlindSummary({ set, outcomes, uncertain }: SetOutcome): string {
  const out: string[] = [`Blind summary for ${set.name} (counts only, uncertain lines excluded)\n`];

  const bySource = groupBy(outcomes, (o) => o.fixture.source ?? 'none');
  out.push(
    formatTable(SOURCE_HEADERS, [
      lineRow('all', outcomes),
      ...[...bySource].sort().map(([source, group]) => lineRow(source, group)),
    ]),
    '',
  );

  const wrong = outcomes.filter((o) => !o.result.line);
  const classes = countMap(wrong.flatMap(failureClasses));
  out.push(
    'Failure classes (a wrong line can count in more than one)\n',
    formatTable(
      ['Class', 'Lines'],
      classes.map(([name, n]) => [name, String(n)]),
    ),
    '',
  );

  const shapes = countMap(wrong.map((o) => o.fixture.shape));
  out.push(
    'Wrong lines by labelled shape\n',
    formatTable(
      ['Shape', 'Wrong'],
      shapes.map(([name, n]) => [name, String(n)]),
    ),
    '',
  );

  const reasons = countMap(outcomes.flatMap((o) => o.reasons));
  out.push(
    'Flag reasons on confident lines\n',
    formatTable(
      ['Reason', 'Lines flagged'],
      reasons.map(([name, n]) => [name, String(n)]),
    ),
    '',
  );

  out.push(
    `Uncertain lines (reported apart; not in any number above)\n`,
    formatTable(SOURCE_HEADERS, [lineRow('uncertain', uncertain)]),
  );
  return out.join('\n');
}
