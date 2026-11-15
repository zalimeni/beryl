import {
  accuracy,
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

/** The default covers the hand-labelled sets only, so an export never changes the docs tables. */
export function renderReport(sets: readonly FixtureSet[] = CURATED_SETS): Report {
  const results = sets.map(evaluateSet);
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
      ['Set', 'Flagged', 'Wrong', 'Caught', 'Slipped', 'False alarms', 'Auto-accepted right'],
      results.map(({ set, outcomes }) => {
        const f = flagStats(outcomes);
        return [
          label(set),
          `${f.flagged} (${pct(f.flagged, f.total)})`,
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

  return { tables, text: out.join('\n'), sets: results };
}
