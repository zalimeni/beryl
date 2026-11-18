import { describe, expect, it } from 'vitest';
import { createKeyLookup, KEY_CACHE_MS, KEY_REFETCH_MS, KeySourceError, parseJwks } from './keys';

function source(documents: unknown[]) {
  let now = 0;
  let calls = 0;
  const lookup = createKeyLookup({
    fetchJwks: async () => {
      const document = documents[Math.min(calls, documents.length - 1)];
      calls += 1;
      if (document instanceof Error) throw document;
      return document;
    },
    nowMs: () => now,
  });
  return {
    lookup,
    calls: () => calls,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

const A = { keys: [{ kid: 'a', kty: 'EC' }] };
const AB = {
  keys: [
    { kid: 'a', kty: 'EC' },
    { kid: 'b', kty: 'EC' },
  ],
};

describe('parseJwks', () => {
  it.each([[null], [{}], [{ keys: 'x' }]])('refuses %j', (document) => {
    expect(() => parseJwks(document)).toThrow(KeySourceError);
  });

  it('skips keys without a kid', () => {
    expect([...parseJwks({ keys: [{ kty: 'EC' }, { kid: 'a' }, 3] }).keys()]).toEqual(['a']);
  });
});

describe('createKeyLookup', () => {
  it('fetches once and serves from the cache', async () => {
    const s = source([A]);
    expect(await s.lookup('a')).toEqual({ kid: 'a', kty: 'EC' });
    expect(await s.lookup('a')).not.toBeNull();
    expect(s.calls()).toBe(1);
  });

  it.each([
    ['refetches for an unknown kid after the refetch gap', KEY_REFETCH_MS, 2, true],
    ['does not refetch for an unknown kid inside the gap', KEY_REFETCH_MS - 1, 1, false],
  ])('%s', async (_name, wait, calls, found) => {
    const s = source([A, AB]);
    await s.lookup('a');
    s.advance(wait);
    expect((await s.lookup('b')) !== null).toBe(found);
    expect(s.calls()).toBe(calls);
  });

  it('refetches when the cache is older than KEY_CACHE_MS', async () => {
    const s = source([A, A]);
    await s.lookup('a');
    s.advance(KEY_CACHE_MS);
    await s.lookup('a');
    expect(s.calls()).toBe(2);
  });

  it('fails closed when the fetch fails', async () => {
    const s = source([new Error('down')]);
    await expect(s.lookup('a')).rejects.toBeInstanceOf(KeySourceError);
  });
});
