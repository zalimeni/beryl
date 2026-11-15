import { createHash } from 'node:crypto';
import type { Fixture } from '@beryl/core/src/ingredients/eval/fixtures';
import { itemKey } from '@beryl/core/src/ingredients/eval/score';
import {
  CORRECTIONS_TUNE_SHARE,
  normalizeForSplit,
  shareOf,
} from '@beryl/core/src/ingredients/eval/split';
import { toOutcome, type DraftFixture, type Outcome, type UnlabelledLine } from './label';
import type { CleanRow, Kind } from './rows';

/** The generated files, as lists. */
export interface Generated {
  tune: Fixture[];
  blind: Fixture[];
  unlabelled: UnlabelledLine[];
}

export interface SynonymCandidate {
  item: string;
  ingredient: string;
  /** Lines in the tuning share that support the pair. */
  count: number;
}

export type SetName = keyof Generated;

export interface SetChange {
  added: number;
  replaced: number;
  removed: number;
}

export interface MergeStats {
  /** Rows whose line is already in a hand-labelled set. */
  inCuratedSet: number;
  /** Extra rows for a line already in this batch, exact or case-only. */
  repeatedInBatch: number;
  /** Lines that were exported before and did not change. */
  unchanged: number;
  /** Lines whose rows in this batch disagree. The most recent was kept. */
  conflictsInBatch: number;
  /** Lines whose new reading differs from the one exported before. The new one replaced it. */
  conflictsWithEarlier: number;
  /** Lines that moved from the unlabelled file to a scored set. */
  promoted: number;
  /** Rows that passed the hygiene checks but held a reading that cannot be a label. */
  invalidReading: number;
  changes: Record<SetName, SetChange>;
}

export interface MergeResult {
  generated: Generated;
  synonyms: SynonymCandidate[];
  /** Blind lines that would have given a synonym candidate. Counted, never listed. */
  synonymsWithheld: number;
  stats: MergeStats;
}

/**
 * When two rows for one line fall on the same day, the view gives no time,
 * so this order decides. A typed fix beats a choice, which beats a
 * confirmation, which beats a report. That fits the app's flow: a person
 * reports a line, then fixes it.
 */
const PRECEDENCE: Record<Kind, number> = {
  fixed_reading: 5,
  new_ingredient: 4,
  matched_ingredient: 3,
  confirmed_right: 2,
  line_edited: 1,
  reported_wrong: 0,
};

const sha = (text: string): string => createHash('sha256').update(text).digest('hex');

/** Fixture id: a hash of the line key. Stable across runs. */
export const fixtureId = (key: string): string => `cx-${sha(key).slice(0, 12)}`;

/**
 * Sort key that shuffles: a keyed hash of the line. The order says nothing
 * about when a line came in, and the same lines always give the same file.
 */
const orderKey = (key: string): string => sha(`beryl-corrections-order\n${key}`);

/** A fixture with its keys in one fixed order, so the file is stable. */
export function canonicalFixture(f: Fixture | (DraftFixture & { id?: string })): Fixture {
  const out: Fixture = {
    id: f.id ?? fixtureId(normalizeForSplit(f.raw)),
    raw: f.raw,
    quantity: f.quantity,
    unit: f.unit,
    item: f.item,
    note: f.note,
  } as Fixture;
  if (f.packageSize)
    out.packageSize = { quantity: f.packageSize.quantity, unit: f.packageSize.unit };
  if (f.assert) out.assert = [...f.assert];
  if (f.ingredient) out.ingredient = f.ingredient;
  out.shape = f.shape;
  if (f.source !== undefined) out.source = f.source;
  return out;
}

export function canonicalUnlabelled(line: UnlabelledLine): UnlabelledLine {
  const p = line.parsed;
  return {
    raw: line.raw,
    kind: line.kind,
    parsed: {
      quantity: p.quantity,
      quantityMax: p.quantityMax,
      unit: p.unit,
      item: p.item,
      note: p.note,
      packageSize: p.packageSize
        ? { quantity: p.packageSize.quantity, unit: p.packageSize.unit }
        : null,
    },
  };
}

type Entry = { set: SetName; value: Fixture | UnlabelledLine };

const serialize = (entry: Entry): string => {
  if (entry.set === 'unlabelled')
    return JSON.stringify(canonicalUnlabelled(entry.value as UnlabelledLine));
  const fixture: Partial<Fixture> = canonicalFixture(entry.value as Fixture);
  delete fixture.id;
  return JSON.stringify(fixture);
};

/** The reading alone, without the line text, so case-only repeats compare equal. */
const labelOf = (entry: Entry): string => {
  const value = JSON.parse(serialize(entry)) as { raw?: string };
  delete value.raw;
  return JSON.stringify(value);
};

function entryOf(outcome: Outcome): Entry | null {
  if (outcome.type === 'invalid') return null;
  if (outcome.type === 'unlabelled')
    return { set: 'unlabelled', value: canonicalUnlabelled(outcome.line) };
  const fixture = canonicalFixture(outcome.fixture);
  const share = shareOf(fixture.raw, CORRECTIONS_TUNE_SHARE);
  return { set: share, value: fixture };
}

interface Candidate {
  row: CleanRow;
  entry: Entry;
  text: string;
}

/** The most recent row wins. Same day: by PRECEDENCE, then by content, so the pick is stable. */
function pickWinner(candidates: Candidate[]): Candidate {
  return [...candidates].sort(
    (a, b) =>
      b.row.createdOn.localeCompare(a.row.createdOn) ||
      PRECEDENCE[b.row.kind] - PRECEDENCE[a.row.kind] ||
      a.text.localeCompare(b.text),
  )[0]!;
}

const labelled = (entry: Entry): boolean => entry.set !== 'unlabelled';

function synonymsFrom(fixtures: readonly Fixture[]): Map<string, SynonymCandidate> {
  const map = new Map<string, SynonymCandidate>();
  for (const f of fixtures) {
    if (f.shape !== 'matched_ingredient' && f.shape !== 'new_ingredient') continue;
    if (!f.item || !f.ingredient || itemKey(f.item) === itemKey(f.ingredient)) continue;
    const id = JSON.stringify([f.item, f.ingredient]);
    const hit = map.get(id) ?? { item: f.item, ingredient: f.ingredient, count: 0 };
    hit.count += 1;
    map.set(id, hit);
  }
  return map;
}

const emptyChange = (): SetChange => ({ added: 0, replaced: 0, removed: 0 });

/**
 * Merge a batch of clean rows into the generated files.
 *
 * Rows are grouped by line key. A line already in a hand-labelled set is
 * dropped. Otherwise the most recent row's reading is the line's reading,
 * and it replaces whatever an earlier export wrote for that line. The 80/20
 * share comes from the line text alone, so a replaced line stays in its
 * share. Every row from the one-day overlap that was exported before gives
 * the same reading again, so it changes nothing.
 */
export function mergeBatch(
  rows: readonly CleanRow[],
  existing: Generated,
  curatedKeys: ReadonlySet<string>,
): MergeResult {
  const stats: MergeStats = {
    inCuratedSet: 0,
    repeatedInBatch: 0,
    unchanged: 0,
    conflictsInBatch: 0,
    conflictsWithEarlier: 0,
    promoted: 0,
    invalidReading: 0,
    changes: { tune: emptyChange(), blind: emptyChange(), unlabelled: emptyChange() },
  };

  const current = new Map<string, Entry>();
  for (const set of ['tune', 'blind', 'unlabelled'] as const) {
    for (const value of existing[set]) current.set(normalizeForSplit(value.raw), { set, value });
  }

  const groups = new Map<string, Candidate[]>();
  for (const row of rows) {
    const entry = entryOf(toOutcome(row));
    if (entry === null) {
      stats.invalidReading += 1;
      continue;
    }
    const list = groups.get(row.key) ?? [];
    list.push({ row, entry, text: serialize(entry) });
    groups.set(row.key, list);
  }

  for (const [key, candidates] of groups) {
    if (curatedKeys.has(key)) {
      stats.inCuratedSet += candidates.length;
      continue;
    }
    stats.repeatedInBatch += candidates.length - 1;
    const winner = pickWinner(candidates);
    const labels = new Set(
      candidates.filter((c) => labelled(c.entry)).map((c) => labelOf(c.entry)),
    );
    if (labels.size > 1 || (!labelled(winner.entry) && labels.size > 0)) {
      stats.conflictsInBatch += 1;
    }

    const before = current.get(key);
    if (before && serialize(before) === winner.text) {
      stats.unchanged += 1;
      continue;
    }
    if (before) {
      // A changed label, or a label that a newer report overrides, is a conflict.
      // A report that a later label answers is a promotion.
      if (labelled(before) && labelOf(before) !== labelOf(winner.entry)) {
        stats.conflictsWithEarlier += 1;
      } else if (labelled(winner.entry)) stats.promoted += 1;
      if (before.set === winner.entry.set) {
        stats.changes[before.set].replaced += 1;
      } else {
        stats.changes[before.set].removed += 1;
        stats.changes[winner.entry.set].added += 1;
      }
    } else {
      stats.changes[winner.entry.set].added += 1;
    }
    current.set(key, winner.entry);
  }

  const pick = <T extends Fixture | UnlabelledLine>(set: SetName): T[] =>
    [...current.entries()]
      .filter(([, entry]) => entry.set === set)
      .sort(([a], [b]) => orderKey(a).localeCompare(orderKey(b)))
      .map(([, entry]) => entry.value as T);

  const generated: Generated = {
    tune: pick<Fixture>('tune').map(canonicalFixture),
    blind: pick<Fixture>('blind').map(canonicalFixture),
    unlabelled: pick<UnlabelledLine>('unlabelled').map(canonicalUnlabelled),
  };

  const synonyms = [...synonymsFrom(generated.tune).values()].sort(
    (a, b) =>
      b.count - a.count || a.item.localeCompare(b.item) || a.ingredient.localeCompare(b.ingredient),
  );
  const synonymsWithheld = [...synonymsFrom(generated.blind).values()].reduce(
    (sum, s) => sum + s.count,
    0,
  );
  return { generated, synonyms, synonymsWithheld, stats };
}
