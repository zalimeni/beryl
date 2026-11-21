import { afterEach, describe, expect, it, vi } from 'vitest';

const lookup = vi.hoisted(() => vi.fn());
vi.mock('node:dns/promises', () => ({ lookup }));

import { defaultDeps } from './node-deps';

afterEach(() => {
  vi.restoreAllMocks();
  lookup.mockReset();
});

describe('defaultDeps.resolve', () => {
  it('returns every address, IPv4 and IPv6, from one lookup', async () => {
    lookup.mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
      { address: '2606:2800:220:1::1', family: 6 },
    ]);
    await expect(defaultDeps.resolve('recipes.example')).resolves.toEqual([
      '93.184.216.34',
      '2606:2800:220:1::1',
    ]);
    expect(lookup).toHaveBeenCalledWith('recipes.example', { all: true, verbatim: true });
  });

  it('lets a failed lookup throw, so the fetch fails closed', async () => {
    lookup.mockRejectedValue(new Error('ENOTFOUND'));
    await expect(defaultDeps.resolve('nope.example')).rejects.toThrow('ENOTFOUND');
  });
});

describe('defaultDeps.fetch', () => {
  it('never caches, and keeps the other options', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('ok'));
    await defaultDeps.fetch('https://recipes.example/', { redirect: 'manual' });
    expect(spy).toHaveBeenCalledWith('https://recipes.example/', {
      redirect: 'manual',
      cache: 'no-store',
    });
  });
});
