import { buildCatalogIndex, type CatalogEntry } from '../match';
import {
  accuracy,
  appFlagStats,
  byShape,
  evaluateSet,
  flagStats,
  type LineOutcome,
  type SetOutcome,
} from './evaluate';
import { CURATED_SETS, type FixtureSet } from './fixtures';

const pct = (part: number, whole: number): string =>
  whole === 0 ? 'n/a' : `${((100 * part) / whole).toFixed(1)}%`;

/** Half-width of the 95% Wilson interval, in percentage points. */
function wilsonHalfWidth(right: number, total: number): string {
  if (total === 0) return 'n/a';
  const z = 1.96;
  const p = right / total;
  const half =
    (z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total))) / (1 + (z * z) / total);
  return `±${(100 * half).toFixed(1)}`;
}

/** Render a markdown table. The first column is left-aligned and the rest are right-aligned. */
export function formatTable(headers: string[], rows: string[][]): string {
  const widths = headers.map((h, c) => Math.max(h.length, ...rows.map((r) => (r[c] ?? '').length)));
  const format = (cells: string[]): string =>
    `| ${cells
      .map((cell, c) => (c === 0 ? cell.padEnd(widths[c]!) : cell.padStart(widths[c]!)))
      .join(' | ')} |`;
  const divider = `| ${widths.map((w, c) => (c === 0 ? '-'.repeat(w) : `${'-'.repeat(w - 1)}:`)).join(' | ')} |`;
  return [format(headers), divider, ...rows.map(format)].join('\n');
}

function label(set: FixtureSet): string {
  const tags = [set.blind ? 'blind' : null, set.historical ? 'historical' : null].filter(Boolean);
  return tags.length ? `${set.name} (${tags.join(', ')})` : set.name;
}

export interface Report {
  /** Every markdown table in the output, in order. The document must hold each one verbatim. */
  tables: string[];
  text: string;
  sets: SetOutcome[];
}

/** An entry of the catalog file: the name and the other names, as in `canonical_ingredients`. */
export interface CatalogFileEntry {
  name: string;
  aliases: readonly string[];
}

/** The name stands in for the id, since the eval only asks whether a line matched. */
export const catalogEntries = (file: readonly CatalogFileEntry[]): CatalogEntry[] =>
  file.map(({ name, aliases }) => ({ id: name, name, aliases }));

/**
 * The default covers the hand-labelled sets only, so an export never changes the docs tables.
 * With a catalog, the flag table gains a "Flagged in app" column and a table of both rates
 * follows the reasons. The first three tables keep their order.
 */
export function renderReport(
  sets: readonly FixtureSet[] = CURATED_SETS,
  catalog?: readonly CatalogFileEntry[],
): Report {
  const index = catalog ? buildCatalogIndex(catalogEntries(catalog)) : undefined;
  const results = sets.map((set) => evaluateSet(set, index));
  const tables: string[] = [];
  const out: string[] = [];
  const add = (title: string, table: string): void => {
    tables.push(table);
    out.push(`${title}\n`, `${table}\n`);
  };

  add(
    'Accuracy (line = quantity, unit, and item all right)',
    formatTable(
      ['Set', 'Lines', 'Quantity', 'Unit', 'Item', 'Package', 'Note*', 'Line', 'Line 95% CI'],
      results.map(({ set, outcomes }) => {
        const a = accuracy(outcomes);
        return [
          label(set),
          String(a.total),
          pct(a.quantity, a.totals.quantity),
          pct(a.unit, a.totals.unit),
          pct(a.item, a.totals.item),
          pct(a.packageSize, a.totals.packageSize),
          pct(a.note, a.totals.note),
          pct(a.line, a.total),
          wilsonHalfWidth(a.line, a.total),
        ];
      }),
    ),
  );

  add(
    'Flag rule (wrong = quantity, unit, or item wrong)',
    formatTable(
      [
        'Set',
        'Flagged',
        ...(index ? ['Flagged in app'] : []),
        'Wrong',
        'Caught',
        'Slipped',
        'False alarms',
        'Auto-accepted right',
      ],
      results.map(({ set, outcomes }) => {
        const f = flagStats(outcomes);
        const a = appFlagStats(outcomes);
        return [
          label(set),
          `${f.flagged} (${pct(f.flagged, f.total)})`,
          ...(index ? [`${a.appFlagged} (${pct(a.appFlagged, a.total)})`] : []),
          String(f.wrong),
          String(f.caught),
          String(f.slipped),
          String(f.falseAlarms),
          `${pct(f.autoAcceptedRight, f.autoAccepted)} (${f.autoAcceptedRight}/${f.autoAccepted})`,
        ];
      }),
    ),
  );

  const all: LineOutcome[] = results.flatMap((r) => r.outcomes);
  const reasons = [...new Set(all.flatMap((o) => o.reasons))].sort();
  add(
    `Flag reasons (all sets run)`,
    formatTable(
      ['Reason', 'Lines flagged', 'Parse wrong', 'Parse right'],
      reasons.map((reason) => {
        const hits = all.filter((o) => o.reasons.includes(reason));
        const wrong = hits.filter((o) => !o.result.line).length;
        return [reason, String(hits.length), String(wrong), String(hits.length - wrong)];
      }),
    ),
  );

  const shapeMaps = results.map((r) => byShape(r.outcomes));
  const shapes = [...byShape(all).entries()]
    .sort((a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0]))
    .map(([shape]) => shape);
  add(
    'Line accuracy by shape (right/total)',
    formatTable(
      ['Shape', ...results.map((r) => label(r.set)), 'All'],
      shapes.map((shape) => {
        const total = byShape(all).get(shape)!;
        return [
          shape,
          ...shapeMaps.map((m) => {
            const s = m.get(shape);
            return s ? `${s.right}/${s.total}` : '-';
          }),
          `${total.right}/${total.total}`,
        ];
      }),
    ),
  );

  if (index) {
    add(
      'Flag rate: parser alone and in the app (the app adds "not in the catalog" and "equipment")',
      formatTable(
        [
          'Set',
          'Lines',
          'Flagged by parser',
          'Flagged in app',
          'Not in catalog',
          'Only not in catalog',
          'Equipment',
        ],
        results.map(({ set, outcomes }) => {
          const a = appFlagStats(outcomes);
          return [
            label(set),
            String(a.total),
            `${a.parserFlagged} (${pct(a.parserFlagged, a.total)})`,
            `${a.appFlagged} (${pct(a.appFlagged, a.total)})`,
            String(a.unmatched),
            String(a.onlyUnmatched),
            String(a.equipment),
          ];
        }),
      ),
    );
  }

  return { tables, text: out.join('\n'), sets: results };
}
