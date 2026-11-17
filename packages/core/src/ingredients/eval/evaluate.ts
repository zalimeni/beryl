import { matchLineItem, type CatalogIndex } from '../match';
import { parseIngredientLine } from '../parse';
import { reviewReasonsWithMatch } from '../rows';
import type { ParsedIngredient, ReviewReason } from '../types';
import { loadFixtures, type Fixture, type FixtureSet } from './fixtures';
import { score, type FieldResult } from './score';

export interface LineOutcome {
  fixture: Fixture;
  parsed: ParsedIngredient;
  result: FieldResult;
  reasons: ReviewReason[];
  flagged: boolean;
  /** Reasons the app shows: the parser's plus `unmatched-item`. Set only when a catalog is given. */
  appReasons?: ReviewReason[];
  /** Flagged in the app. Set only when a catalog is given. */
  appFlagged?: boolean;
}

export interface SetOutcome {
  set: FixtureSet;
  /** Lines with a confident label. Every headline number is computed from these. */
  outcomes: LineOutcome[];
  /** Lines the labeller marked `uncertain`. Reported on their own, never in the headline. */
  uncertain: LineOutcome[];
}

export function evaluateFixtures(
  fixtures: readonly Fixture[],
  catalog?: CatalogIndex,
): LineOutcome[] {
  return fixtures.map((fixture) => {
    const parsed = parseIngredientLine(fixture.raw);
    const app = catalog
      ? reviewReasonsWithMatch(
          parsed,
          parsed.item === null ? { id: null, method: 'none' } : matchLineItem(parsed.item, catalog),
        )
      : undefined;
    return {
      ...(app ? { appReasons: app, appFlagged: app.length > 0 } : {}),
      fixture,
      parsed,
      result: score(fixture, parsed),
      reasons: parsed.reviewReasons,
      flagged: parsed.needsReview,
    };
  });
}

export function evaluateSet(set: FixtureSet, catalog?: CatalogIndex): SetOutcome {
  const all = evaluateFixtures(loadFixtures(set.name), catalog);
  return {
    set,
    outcomes: all.filter((o) => !o.fixture.uncertain),
    uncertain: all.filter((o) => o.fixture.uncertain),
  };
}

const count = (outcomes: readonly LineOutcome[], pick: (o: LineOutcome) => boolean): number =>
  outcomes.filter(pick).length;

export interface Accuracy {
  total: number;
  /** Lines that assert each field. The same as `total` for a set with no `assert` lists. */
  totals: Record<'quantity' | 'unit' | 'item' | 'packageSize' | 'note', number>;
  quantity: number;
  unit: number;
  item: number;
  packageSize: number;
  note: number;
  line: number;
}

export function accuracy(outcomes: readonly LineOutcome[]): Accuracy {
  const right = (field: keyof Accuracy['totals']): number =>
    count(outcomes, (o) => o.result.checked[field] && o.result[field]);
  const checked = (field: keyof Accuracy['totals']): number =>
    count(outcomes, (o) => o.result.checked[field]);
  return {
    total: outcomes.length,
    totals: {
      quantity: checked('quantity'),
      unit: checked('unit'),
      item: checked('item'),
      packageSize: checked('packageSize'),
      note: checked('note'),
    },
    quantity: right('quantity'),
    unit: right('unit'),
    item: right('item'),
    packageSize: right('packageSize'),
    note: right('note'),
    line: count(outcomes, (o) => o.result.line),
  };
}

export interface FlagStats {
  total: number;
  flagged: number;
  /** Quantity, unit, or item is wrong. */
  wrong: number;
  /** Wrong and flagged. */
  caught: number;
  /** Wrong and not flagged. These reach the user unnoticed. */
  slipped: number;
  /** Right but flagged. They cost review time only. */
  falseAlarms: number;
  /** Lines that pass without review, and how many of them are right. */
  autoAccepted: number;
  autoAcceptedRight: number;
}

export function flagStats(outcomes: readonly LineOutcome[]): FlagStats {
  const wrong = (o: LineOutcome): boolean => !o.result.line;
  return {
    total: outcomes.length,
    flagged: count(outcomes, (o) => o.flagged),
    wrong: count(outcomes, wrong),
    caught: count(outcomes, (o) => wrong(o) && o.flagged),
    slipped: count(outcomes, (o) => wrong(o) && !o.flagged),
    falseAlarms: count(outcomes, (o) => !wrong(o) && o.flagged),
    autoAccepted: count(outcomes, (o) => !o.flagged),
    autoAcceptedRight: count(outcomes, (o) => !o.flagged && !wrong(o)),
  };
}

export function byShape(
  outcomes: readonly LineOutcome[],
): Map<string, { total: number; right: number }> {
  const map = new Map<string, { total: number; right: number }>();
  for (const o of outcomes) {
    const entry = map.get(o.fixture.shape) ?? { total: 0, right: 0 };
    entry.total += 1;
    if (o.result.line) entry.right += 1;
    map.set(o.fixture.shape, entry);
  }
  return map;
}

export interface AppFlagStats {
  total: number;
  /** Flagged by the parser alone. */
  parserFlagged: number;
  /** Flagged in the app: the parser's reasons, `unmatched-item`, or `equipment`. */
  appFlagged: number;
  /** Lines whose only reason is `unmatched-item`. */
  onlyUnmatched: number;
  /** Lines with `unmatched-item`, whether or not the parser also flagged them. */
  unmatched: number;
  /** Lines with `equipment`: a kitchen tool, not a missing food. */
  equipment: number;
}

/** Needs outcomes made with a catalog. A line without app fields counts as its parser flag. */
export function appFlagStats(outcomes: readonly LineOutcome[]): AppFlagStats {
  const reasons = (o: LineOutcome): ReviewReason[] => o.appReasons ?? o.reasons;
  return {
    total: outcomes.length,
    parserFlagged: count(outcomes, (o) => o.flagged),
    appFlagged: count(outcomes, (o) => reasons(o).length > 0),
    onlyUnmatched: count(outcomes, (o) => {
      const r = reasons(o);
      return r.length === 1 && r[0] === 'unmatched-item';
    }),
    unmatched: count(outcomes, (o) => reasons(o).includes('unmatched-item')),
    equipment: count(outcomes, (o) => reasons(o).includes('equipment')),
  };
}
