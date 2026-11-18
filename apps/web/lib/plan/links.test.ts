import { describe, expect, it } from 'vitest';
import { logHref, pickHref, weekHref } from './links';

const ENTRY = '3f2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6b';

describe('plan links', () => {
  it.each([
    [weekHref('2026-11-16'), '/plan?week=2026-11-16'],
    [weekHref('2026-11-16', '2026-11-18'), '/plan?week=2026-11-16#day-2026-11-18'],
    [pickHref('2026-11-18'), '/plan/add?on=2026-11-18'],
    [pickHref('2026-11-18', ENTRY), `/plan/add?on=2026-11-18&swap=${ENTRY}`],
    [logHref('2026-11-17'), '/plan/add?on=2026-11-17&log=1'],
  ])('%s', (actual, expected) => {
    expect(actual).toBe(expected);
  });
});
