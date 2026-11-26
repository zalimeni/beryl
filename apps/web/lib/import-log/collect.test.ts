import { describe, expect, it } from 'vitest';
import { collectSaves } from './collect';

type Result = { ok: true; value: string; unchanged?: boolean } | { ok: false; message: string };

describe('collectSaves', () => {
  it('collects created ids and replaced ids, and returns the results unchanged', async () => {
    const outcomes: Record<string, Result> = {
      new: { ok: true, value: 'n1' },
      write: { ok: true, value: 'r1' },
      same: { ok: true, value: 'r2', unchanged: true },
      bad: { ok: false, message: 'no' },
    };
    const wrapped = collectSaves(
      async (key: string) => outcomes[key === 'bad' ? 'bad' : 'new']!,
      async (id: string, key: string) => outcomes[key]!,
    );
    expect(await wrapped.save('x')).toEqual({ ok: true, value: 'n1' });
    expect(await wrapped.save('bad')).toEqual({ ok: false, message: 'no' });
    await wrapped.replace('r1', 'write');
    await wrapped.replace('r2', 'same');
    await wrapped.replace('r3', 'bad');
    expect(wrapped.collected).toEqual({ created: ['n1'], replaced: ['r1'] });
  });
});
