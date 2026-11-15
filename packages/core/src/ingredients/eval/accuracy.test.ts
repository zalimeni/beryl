import { describe, expect, it } from 'vitest';
import { accuracy, evaluateSet, flagStats } from './evaluate';
import { FIXTURE_SETS } from './fixtures';

/**
 * Regression floors for the sets the parser was built on. Each floor sits
 * just under the number the parser reached. A change that drops below one
 * fails CI. Raise a floor when the parser improves. Never lower one to make
 * a change pass: fix the change, or add a fixture and explain the loss.
 *
 * The blind sets have no floor here. They are for reporting only.
 */
const FLOORS = {
  dev: {
    quantity: 0.99,
    unit: 0.99,
    item: 0.99,
    line: 0.99,
    autoAcceptedRight: 0.99,
    maxFlagRate: 0.08,
  },
  dev2: {
    quantity: 0.99,
    unit: 0.99,
    item: 0.99,
    line: 0.99,
    autoAcceptedRight: 0.99,
    maxFlagRate: 0.1,
  },
  dev3: {
    quantity: 0.99,
    unit: 0.99,
    item: 0.99,
    line: 0.99,
    autoAcceptedRight: 0.99,
    maxFlagRate: 0.06,
  },
} as const;

describe.each(Object.entries(FLOORS))('accuracy floor on %s', (name, floor) => {
  const set = FIXTURE_SETS.find((s) => s.name === name)!;
  const { outcomes } = evaluateSet(set);
  const a = accuracy(outcomes);
  const f = flagStats(outcomes);

  it.each(['quantity', 'unit', 'item', 'line'] as const)('reads %s well', (field) => {
    expect(a[field] / a.total).toBeGreaterThanOrEqual(floor[field]);
  });

  it('accepts only right lines without review', () => {
    expect(f.autoAcceptedRight / f.autoAccepted).toBeGreaterThanOrEqual(floor.autoAcceptedRight);
  });

  it('does not flag too many lines', () => {
    expect(f.flagged / f.total).toBeLessThanOrEqual(floor.maxFlagRate);
  });
});
