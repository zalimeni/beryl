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
}

export interface FixtureSet {
  name: string;
  /**
   * A blind set is frozen. Never read its failures to write a rule. Only
   * its totals are reported.
   */
  blind: boolean;
}

/** Every set, in report order. */
export const FIXTURE_SETS: readonly FixtureSet[] = [
  { name: 'dev', blind: false },
  { name: 'dev2', blind: false },
  { name: 'holdout', blind: true },
  { name: 'holdout2', blind: true },
];

export function loadFixtures(name: string): Fixture[] {
  const url = new URL(`../../../testdata/ingredients/${name}.json`, import.meta.url);
  return JSON.parse(readFileSync(fileURLToPath(url), 'utf8')) as Fixture[];
}
