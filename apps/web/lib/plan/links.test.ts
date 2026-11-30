import { describe, expect, it } from 'vitest';
import { kindHref, leftoversHref, logHref, pickExtraHref, pickHref, weekHref } from './links';

const ENTRY = '3f2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6b';

describe('plan links', () => {
  it.each([
    [weekHref('2026-11-16'), '/plan?week=2026-11-16'],
    [weekHref('2026-11-16', '2026-11-18'), '/plan?week=2026-11-16#day-2026-11-18'],
    [pickHref('2026-11-18'), '/plan/add?on=2026-11-18'],
    [pickHref('2026-11-18', ENTRY), `/plan/add?on=2026-11-18&swap=${ENTRY}`],
    [pickExtraHref('2026-11-18', ENTRY, 'side'), `/plan/add?on=2026-11-18&meal=${ENTRY}&kind=side`],
    [
      pickExtraHref('2026-11-18', ENTRY, 'dessert'),
      `/plan/add?on=2026-11-18&meal=${ENTRY}&kind=dessert`,
    ],
    [logHref('2026-11-17'), '/plan/add?on=2026-11-17&log=1'],
    [leftoversHref('2026-11-18', ENTRY), `/plan?week=2026-11-18&leftovers=${ENTRY}#leftovers`],
  ])('%s', (actual, expected) => {
    expect(actual).toBe(expected);
  });
});

describe('kindHref courses', () => {
  it.each([
    [false, '/plan/add?on=2026-11-20&slot=weeknight_meal'],
    [true, '/plan/add?on=2026-11-20&slot=weeknight_meal&courses=all'],
  ])('allCourses %s', (allCourses, expected) => {
    expect(kindHref('2026-11-20', 'weeknight_meal', '', false, allCourses)).toBe(expected);
  });
});
