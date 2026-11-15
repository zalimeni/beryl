import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** A field that a fixture can assert. */
export type AssertedField = 'quantity' | 'unit' | 'item' | 'packageSize' | 'note';

/** Every field. A fixture with no `assert` list asserts all of them. */
export const ALL_FIELDS: readonly AssertedField[] = [
  'quantity',
  'unit',
  'item',
  'packageSize',
  'note',
];

/** An expected quantity: a number, a [low, high] range, or null when the line has none. */
export type ExpectedQuantity = number | [number, number] | null;

export interface Fixture {
  id: string;
  raw: string;
  quantity: ExpectedQuantity;
  unit: string | null;
  item: string | null;
  note: string | null;
  /** The size of a package or of each counted item. Absent means none. */
  packageSize?: { quantity: number; unit: string } | null;
  /** The one shape that makes this line interesting. Used to group failures. */
  shape: string;
  /**
   * The labeller was not sure what the right answer is. Uncertain lines are
   * left out of the headline numbers and reported on their own.
   */
  uncertain?: boolean;
  /** Why the labeller was not sure. Present when `uncertain` is true. */
  uncertainReason?: string;
  /** A coarse source category, such as `us-blog`. Never a site name. */
  source?: string;
  /** A coarse recipe style, such as `baking` or `soup`. Never a recipe title. */
  style?: string;
  /**
   * The fields that have a known right answer. Absent means all of them.
   * A field that is not listed is not scored, and its value is only for
   * reference (for `item`, it is what the parser read). The Line column
   * counts the listed fields among quantity, unit, and item. Lines from app
   * corrections use this: a fixed reading has no item text, for example.
   */
  assert?: AssertedField[];
  /**
   * The canonical ingredient name a person chose for this line in the app.
   * Present only on lines from app corrections. Never scored.
   */
  ingredient?: string;
}

export interface FixtureSet {
  name: string;
  /**
   * A blind set is frozen. Never read its failures to write a rule. Only
   * its totals are reported.
   */
  blind: boolean;
  /**
   * The set is meant for one later tuning round. `--failures <set> --unblind`
   * then prints its failures. Using that flag ends the set's blind status:
   * after it, change `blind` to false and report the set as a design set.
   * Sets without this flag can never be unblinded from the command line.
   */
  unblindable?: boolean;
  /**
   * Written by the corrections export tool (`tools/corrections-export`),
   * never by hand. Generated sets are left out of the default report and the
   * results tables in docs/ingredient-parsing.md, and have no regression
   * floor until they reach MIN_LINES_FOR_FLOOR confident lines.
   */
  generated?: boolean;
  /**
   * The labels use a convention that has since changed (round 3 changed the
   * reading of alternatives), so the set's score is not comparable any more.
   * It is still run, as a regression check, but headline numbers never come
   * from it.
   */
  historical?: boolean;
}

/** A generated set may get a regression floor once it has this many confident lines. */
export const MIN_LINES_FOR_FLOOR = 200;

/** Every set, in report order. */
export const FIXTURE_SETS: readonly FixtureSet[] = [
  { name: 'dev', blind: false },
  { name: 'dev2', blind: false },
  { name: 'dev3', blind: false },
  // The first four blind sets use the labels from before round 3. Historical: see FixtureSet.
  { name: 'holdout', blind: true, historical: true },
  { name: 'holdout2', blind: true, historical: true },
  // Written after the round 2 parser and flag rule were frozen. Run once. Never tune on it.
  { name: 'holdout3', blind: true, historical: true },
  // Real lines from public recipe pages. Blind. Opt-in unblinding only: see FixtureSet.unblindable.
  { name: 'real', blind: true, unblindable: true, historical: true },
  // The second real capture, split by a hash of each line (see split.ts). Tune on this half.
  { name: 'real2-tune', blind: false },
  // The other half. Blind and clean: nobody reads its lines or failures. Never tune on it.
  { name: 'real2-blind', blind: true, unblindable: true },
  // Written by hand in round 4, under the current conventions, before the round 4 rules were
  // finished. Never tune on it. With real2-blind it gives the headline numbers.
  { name: 'holdout4', blind: true },
  // Lines that people corrected in the app, split 80/20 by a hash of each line (see split.ts).
  { name: 'corrections-tune', blind: false, generated: true },
  // The 20 percent share. Blind: the export never prints it. Never tune on it.
  { name: 'corrections-blind', blind: true, unblindable: true, generated: true },
];

/** The hand-labelled sets. The default report and the docs tables cover these. */
export const CURATED_SETS: readonly FixtureSet[] = FIXTURE_SETS.filter((s) => !s.generated);

/** The folder that holds every fixture set. */
export const FIXTURE_DIR = fileURLToPath(
  new URL('../../../testdata/ingredients/', import.meta.url),
);

export function loadFixtures(name: string): Fixture[] {
  return JSON.parse(readFileSync(join(FIXTURE_DIR, `${name}.json`), 'utf8')) as Fixture[];
}

/** True when the fixture asserts the field. */
export const asserts = (fixture: Fixture, field: AssertedField): boolean =>
  fixture.assert === undefined || fixture.assert.includes(field);
