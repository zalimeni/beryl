import { describe, expect, it } from 'vitest';
import { shareView } from './state';

describe('shareView', () => {
  it.each([
    [false, { status: 'idle' }, 'not-shared'],
    [true, { status: 'idle' }, 'shared'],
    [false, { status: 'link', url: 'u' }, 'new-link'],
    [true, { status: 'link', url: 'u' }, 'new-link'],
    [true, { status: 'stopped' }, 'not-shared'],
    [true, { status: 'error', message: 'm' }, 'shared'],
    [false, { status: 'error', message: 'm' }, 'not-shared'],
  ] as const)('shared=%s %j -> %s', (shared, state, expected) => {
    expect(shareView(shared, state)).toBe(expected);
  });
});
