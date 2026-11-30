import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('../db', () => ({ createRecipesClient: vi.fn() }));
const fetchPictureFromLink = vi.fn();
vi.mock('./replace', () => ({ fetchPictureFromLink }));

const { fulfilPictureWanted } = await import('./wanted');

const ID = '00000000-0000-4000-8000-0000000000c1';
const WANTED = { id: ID, picture_wanted_at: '2026-11-30T00:00:00Z' };

let claim: { data: unknown; error: unknown };
const calls: string[] = [];
const seen: unknown[][] = [];

function client() {
  const chain = {
    eq: (...args: unknown[]) => {
      seen.push(['eq', ...args]);
      return chain;
    },
    not: (...args: unknown[]) => {
      seen.push(['not', ...args]);
      return chain;
    },
    select: async () => {
      calls.push('claim');
      return claim;
    },
  };
  return {
    from: (table: string) => ({
      update: (values: unknown) => {
        seen.push(['update', table, values]);
        return chain;
      },
    }),
  } as never;
}

beforeEach(() => {
  calls.length = 0;
  seen.length = 0;
  claim = { data: [{ id: ID }], error: null };
  fetchPictureFromLink.mockReset();
  fetchPictureFromLink.mockImplementation(async () => {
    calls.push('fetch');
    return { ok: true, path: 'p' };
  });
});

describe('fulfilPictureWanted', () => {
  it('does nothing when no picture is wanted', async () => {
    expect(await fulfilPictureWanted(client(), { id: ID, picture_wanted_at: null })).toBe(false);
    expect(calls).toEqual([]);
  });

  it('clears the flag first, then fetches only if there is none', async () => {
    expect(await fulfilPictureWanted(client(), WANTED)).toBe(true);
    expect(calls).toEqual(['claim', 'fetch']);
    expect(seen).toEqual([
      ['update', 'recipes', { picture_wanted_at: null }],
      ['eq', 'id', ID],
      ['not', 'picture_wanted_at', 'is', null],
    ]);
    expect(fetchPictureFromLink).toHaveBeenCalledWith(expect.anything(), ID, undefined, {
      onlyIfNone: true,
    });
  });

  it('does not fetch when another view claimed the flag', async () => {
    claim = { data: [], error: null };
    expect(await fulfilPictureWanted(client(), WANTED)).toBe(false);
    expect(calls).toEqual(['claim']);
  });

  it('does not fetch when the claim fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    claim = { data: null, error: { code: 'XX000' } };
    expect(await fulfilPictureWanted(client(), WANTED)).toBe(false);
    expect(calls).toEqual(['claim']);
  });

  it('tries once and reports false when the fetch fails', async () => {
    fetchPictureFromLink.mockResolvedValue({ ok: false, reason: 'page' });
    expect(await fulfilPictureWanted(client(), WANTED)).toBe(false);
    expect(fetchPictureFromLink).toHaveBeenCalledTimes(1);
  });

  it('never throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchPictureFromLink.mockRejectedValue(new Error('boom'));
    expect(await fulfilPictureWanted(client(), WANTED)).toBe(false);
  });
});
