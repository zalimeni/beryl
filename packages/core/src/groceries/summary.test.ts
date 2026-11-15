import { describe, expect, it } from 'vitest';
import { pullSummary, pushSummary, type PushCounts } from './summary';

const none: PushCounts = {
  added: 0,
  reopened: 0,
  renamed: 0,
  removed: 0,
  bought: 0,
  delivered: 0,
  open: 0,
  completed: 0,
};

describe('pullSummary', () => {
  it.each([
    [0, false, 'Beryl: nothing to add.'],
    [1, false, 'Beryl: 1 item to add.'],
    [3, false, 'Beryl: 3 items to add.'],
    [100, true, 'Beryl: 100 items to add, and more waiting.'],
  ])('%i items, more %s', (count, more, expected) => {
    expect(pullSummary(count, more)).toBe(expected);
  });
});

describe('pushSummary', () => {
  it.each<[Partial<PushCounts>, number, string]>([
    [{}, 0, 'Beryl: No changes. 0 on the list.'],
    [{ open: 14 }, 0, 'Beryl: No changes. 14 on the list.'],
    [{ added: 2, bought: 1, open: 14 }, 0, 'Beryl: 2 new, 1 bought. 14 on the list.'],
    [
      { added: 1, reopened: 1, bought: 1, renamed: 1, removed: 2, delivered: 3, open: 5 },
      0,
      'Beryl: 1 new, 1 back on the list, 1 bought, 1 renamed, 2 removed, 3 added from Beryl. 5 on the list.',
    ],
    [{ open: 1 }, 1, 'Beryl: No changes. 1 on the list. 1 item had no title and was skipped.'],
    [{ open: 1 }, 2, 'Beryl: No changes. 1 on the list. 2 items had no title and were skipped.'],
  ])('%j, skipped %i', (counts, skipped, expected) => {
    expect(pushSummary({ ...none, ...counts }, skipped)).toBe(expected);
  });
});
