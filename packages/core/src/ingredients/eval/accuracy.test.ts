import { describe, expect, it } from 'vitest';
import { accuracy, evaluateSet, flagStats } from './evaluate';
import { FIXTURE_SETS, MIN_LINES_FOR_FLOOR } from './fixtures';

/**
 * Regression floors for the sets the parser was built on. Each floor sits
 * just under the number the parser reached. A change that drops below one
 * fails CI. Raise a floor when the parser improves. Never lower one to make
 * a change pass: fix the change, or add a fixture and explain the loss.
 *
 * Generated sets (lines from app corrections) have no floor until they
 * hold MIN_LINES_FOR_FLOOR confident lines. Then a floor may be added here.
 * The export tool never adds one, so an export cannot break CI this way.
 *
 * The blind sets have no floor here. They are for reporting only. A floor
 * for a blind set would need its numbers, so it would end its blind status.
 */
const FLOORS = {
  dev: {
    quantity: 0.99,
    unit: 0.99,
    item: 0.99,
    line: 0.99,
    autoAcceptedRight: 0.99,
    maxFlagRate: 0.05,
  },
  dev2: {
    quantity: 0.99,
    unit: 0.99,
    item: 0.99,
    line: 0.99,
    autoAcceptedRight: 0.99,
    maxFlagRate: 0.08,
  },
  dev3: {
    quantity: 0.99,
    unit: 0.99,
    item: 0.99,
    line: 0.99,
    autoAcceptedRight: 0.99,
    // Round 4 added 39 lines. Five of them are flagged on purpose (a second
    // amount, "honey or maple syrup", "salt + pepper"), so the rate rose from
    // 2.8% to 4.0%. The 290 older lines are flagged exactly as before.
    maxFlagRate: 0.04,
  },
  // The tuning half of the second real capture. The blind half has no floor.
  'real2-tune': {
    quantity: 0.99,
    unit: 0.99,
    item: 0.98,
    line: 0.98,
    autoAcceptedRight: 0.99,
    maxFlagRate: 0.05,
  },
} as const;

describe.each(Object.entries(FLOORS))('accuracy floor on %s', (name, floor) => {
  const set = FIXTURE_SETS.find((s) => s.name === name)!;
  const { outcomes } = evaluateSet(set);
  const a = accuracy(outcomes);
  const f = flagStats(outcomes);

  it.each(['quantity', 'unit', 'item', 'line'] as const)('reads %s well', (field) => {
    const total = field === 'line' ? a.total : a.totals[field];
    expect(a[field] / total).toBeGreaterThanOrEqual(floor[field]);
  });

  it('accepts only right lines without review', () => {
    expect(f.autoAcceptedRight / f.autoAccepted).toBeGreaterThanOrEqual(floor.autoAcceptedRight);
  });

  it('does not flag too many lines', () => {
    expect(f.flagged / f.total).toBeLessThanOrEqual(floor.maxFlagRate);
  });
});

describe('floors and generated sets', () => {
  it.each(Object.keys(FLOORS))('%s is a tuning set, large enough for a floor', (name) => {
    const set = FIXTURE_SETS.find((s) => s.name === name)!;
    expect(set.blind).toBe(false);
    if (set.generated) {
      expect(evaluateSet(set).outcomes.length).toBeGreaterThanOrEqual(MIN_LINES_FOR_FLOOR);
    }
  });
});
