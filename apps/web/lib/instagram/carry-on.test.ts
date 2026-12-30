import { describe, expect, it, vi } from 'vitest';
import { planCarryOn, withoutCarryOn, type CarryOnDeps } from './carry-on';
import type { RunReport } from './run';

const links = ['a', 'b', 'c'];
const deps = (over: Partial<CarryOnDeps> = {}): CarryOnDeps => ({
  links: async () => links,
  start: vi.fn(async () => ({ ok: true })),
  ...over,
});

describe('planCarryOn', () => {
  it('goes on from where the run got', async () => {
    const given = deps();
    expect(await planCarryOn(given, 2)).toEqual({ kind: 'go', links, first: 2 });
    expect(given.start).toHaveBeenCalledWith(3, 2);
  });

  it.each<[string, Partial<CarryOnDeps>, number, boolean]>([
    ['no stored links', { links: async () => null }, 1, true],
    ['nothing left to read', {}, 3, true],
    ['a run that is gone', { start: async () => ({ ok: false, gone: true }) }, 1, true],
    ['a database that failed', { start: async () => ({ ok: false }) }, 1, false],
  ])('fails with %s', async (_name, over, reached, lost) => {
    expect(await planCarryOn(deps(over), reached)).toEqual({ kind: 'failed', lost });
  });

  it('lets a network error through, so the button stays', async () => {
    const offline = deps({ links: () => Promise.reject(new Error('offline')) });
    await expect(planCarryOn(offline, 0)).rejects.toThrow('offline');
  });
});

describe('withoutCarryOn', () => {
  it('keeps the summary and drops the offer', () => {
    const report = { nextStart: 40, replaced: 3 } as RunReport;
    expect(withoutCarryOn({ report, runId: 'r', carried: false })).toEqual({
      report: { nextStart: null, replaced: 3 },
      runId: null,
      carried: false,
    });
  });
});
