import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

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
}

/** Every set, in report order. */
export const FIXTURE_SETS: readonly FixtureSet[] = [
  { name: 'dev', blind: false },
  { name: 'dev2', blind: false },
  { name: 'dev3', blind: false },
  { name: 'holdout', blind: true },
  { name: 'holdout2', blind: true },
  // Written after the round 2 parser and flag rule were frozen. Run once. Never tune on it.
  { name: 'holdout3', blind: true },
  // Real lines from public recipe pages. Blind. Opt-in unblinding only: see FixtureSet.unblindable.
  { name: 'real', blind: true, unblindable: true },
  // The second real capture, split by a hash of each line (see split.ts). Tune on this half.
  { name: 'real2-tune', blind: false },
  // The other half. Blind and clean: nobody reads its lines or failures. Never tune on it.
  { name: 'real2-blind', blind: true, unblindable: true },
];

export function loadFixtures(name: string): Fixture[] {
  const url = new URL(`../../../testdata/ingredients/${name}.json`, import.meta.url);
  return JSON.parse(readFileSync(fileURLToPath(url), 'utf8')) as Fixture[];
}
