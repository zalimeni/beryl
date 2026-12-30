import { describe, expect, it } from 'vitest';
import {
  asSeenHere,
  countsText,
  runState,
  runToCarryOn,
  STALE_AFTER_MS,
  stateText,
  type RecentRun,
} from './progress';

const NOW = Date.parse('2030-01-01T12:00:00Z');
const at = (ago: number) => new Date(NOW - ago).toISOString();

const run: RecentRun = {
  id: 'a',
  source: 'paprika',
  label: null,
  when: '1 January',
  mine: true,
  state: 'stopped',
  total: 120,
  done: 40,
  saved: 38,
  toFix: 2,
  failed: 1,
  fileSize: 10,
};

describe('runState', () => {
  it.each<[string, string | null, number, string | null, string]>([
    ['a run with no progress', null, 0, null, 'done'],
    ['a fresh running run', 'running', 1000, null, 'running'],
    ['a silent running run', 'running', STALE_AFTER_MS + 1, null, 'stopped'],
    ['a stopped run', 'stopped', 0, null, 'stopped'],
    ['a finished run', 'done', 0, null, 'done'],
    ['an undone run', 'running', 0, at(0), 'undone'],
  ])('%s', (_name, state, ago, undone_at, expected) => {
    expect(runState({ state, progress_at: at(ago), undone_at }, NOW)).toBe(expected);
  });
});

describe('asSeenHere', () => {
  it.each<[string, string | null, string]>([
    ['this tab started it before a reload', 'a', 'stopped'],
    ['another screen runs it', 'b', 'running'],
    ['this tab started nothing', null, 'running'],
  ])('when %s', (_name, mine, expected) => {
    expect(asSeenHere({ ...run, state: 'running' }, mine).state).toBe(expected);
  });
});

describe('runToCarryOn', () => {
  it.each<[string, RecentRun[], boolean]>([
    ['the newest stopped run', [run], true],
    ['no runs', [], false],
    ['an older stopped run', [{ ...run, state: 'done' }, run], false],
    ['someone else’s run', [{ ...run, mine: false }], false],
    ['a running run', [{ ...run, state: 'running' }], false],
    ['a run that read everything', [{ ...run, done: 120 }], false],
  ])('%s', (_name, runs, offered) => {
    expect(runToCarryOn(runs) !== null).toBe(offered);
  });
});

describe('words', () => {
  it('leaves out counts the run did not keep', () => {
    expect(countsText(run)).toBe('38 saved, 2 to fix, 1 failed');
    expect(countsText({ saved: 1, toFix: null, failed: null })).toBe('1 saved');
  });

  it.each<[RecentRun['state'], string]>([
    ['running', 'Read 40 of 120'],
    ['stopped', 'Stopped at 40 of 120'],
    ['done', 'Finished'],
    ['undone', 'Undone'],
  ])('names a %s run', (state, text) => {
    expect(stateText({ ...run, state })).toBe(text);
  });
});
