import { describe, expect, it } from 'vitest';
import { isPlanSlot, PLAN_SLOTS, SLOT_LABELS } from './options';

describe('plan slots', () => {
  it.each([
    ['weeknight_meal', true],
    ['prep_session', true],
    ['leftovers', true],
    ['frozen', true],
    ['brunch', false],
    ['', false],
    [null, false],
  ])('isPlanSlot(%j) is %s', (value, expected) => {
    expect(isPlanSlot(value)).toBe(expected);
  });

  it('labels every slot', () => {
    for (const slot of PLAN_SLOTS) expect(SLOT_LABELS[slot]).toMatch(/^[A-Z]/);
  });
});
