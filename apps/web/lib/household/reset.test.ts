import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Database } from '../supabase/database.types';
import { resetHouseholdData } from './reset';
import { removeAllRecipePictures } from './reset-pictures';
import { tryLoadResetCounts } from './reset-counts';

type Client = SupabaseClient<Database>;

interface Calls {
  order: string[];
}

function fakeClient(opts: {
  rpcError?: { code: string } | null;
  folders?: string[];
  files?: Record<string, string[]>;
  removeError?: boolean;
  calls?: Calls;
}) {
  const calls = opts.calls ?? { order: [] };
  const removed: string[][] = [];
  const bucket = {
    list: vi.fn(async (path: string) => {
      calls.order.push(`list:${path}`);
      if (path === '') return { data: (opts.folders ?? []).map((name) => ({ name })), error: null };
      return { data: (opts.files?.[path] ?? []).map((name) => ({ name })), error: null };
    }),
    remove: vi.fn(async (paths: string[]) => {
      calls.order.push('remove');
      removed.push(paths);
      return { error: opts.removeError ? { message: 'x' } : null };
    }),
  };
  const client = {
    rpc: vi.fn<(name: string, args?: unknown) => Promise<{ error: { code: string } | null }>>(
      async () => {
        calls.order.push('rpc');
        return { error: opts.rpcError ?? null };
      },
    ),
    storage: { from: vi.fn(() => bucket) },
  } as unknown as Client;
  return { client, bucket, removed, calls };
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('resetHouseholdData', () => {
  it('runs the database step before it touches storage, then removes every file', async () => {
    const f = fakeClient({
      folders: ['r1', 'r2'],
      files: { r1: ['a.webp', 'a-thumb.webp'], r2: ['b.webp'] },
    });
    expect(await resetHouseholdData(f.client)).toEqual({
      ok: true,
      picturesRemoved: true,
      catalogReset: false,
    });
    expect(f.calls.order[0]).toBe('rpc');
    expect(f.removed).toEqual([['r1/a.webp', 'r1/a-thumb.webp'], ['r2/b.webp']]);
  });

  it.each([
    ['no options', undefined, false],
    ['the catalog option on', { resetCatalog: true }, true],
    ['the catalog option off', { resetCatalog: false }, false],
  ])('sends %s to the database function', async (_name, options, expected) => {
    const f = fakeClient({});
    await resetHouseholdData(f.client, options);
    expect(f.client.rpc).toHaveBeenCalledWith('reset_household_data', {
      p_reset_catalog: expected,
    });
  });

  it('leaves storage alone when the database step fails', async () => {
    const f = fakeClient({
      rpcError: { code: '08006' },
      folders: ['r1'],
      files: { r1: ['a.webp'] },
    });
    const result = await resetHouseholdData(f.client);
    expect(result).toEqual({
      ok: false,
      message: 'The reset did not go through. Nothing was deleted.',
    });
    expect(f.bucket.list).not.toHaveBeenCalled();
    expect(f.bucket.remove).not.toHaveBeenCalled();
  });

  it('says plainly that only an admin can reset', async () => {
    const f = fakeClient({ rpcError: { code: '42501' } });
    expect(await resetHouseholdData(f.client)).toEqual({
      ok: false,
      message: 'Only an admin can reset household data.',
    });
    expect(f.bucket.list).not.toHaveBeenCalled();
  });

  it('still succeeds when a picture cannot be removed, and says so', async () => {
    const f = fakeClient({ folders: ['r1'], files: { r1: ['a.webp'] }, removeError: true });
    expect(await resetHouseholdData(f.client)).toEqual({
      ok: true,
      picturesRemoved: false,
      catalogReset: false,
    });
  });
});

describe('removeAllRecipePictures', () => {
  it('does nothing for an empty bucket', async () => {
    const f = fakeClient({});
    expect(await removeAllRecipePictures(f.client)).toBe(true);
    expect(f.bucket.remove).not.toHaveBeenCalled();
  });
});

describe('removeAllRecipePictures paging', () => {
  it('keeps removing a folder with more than one page of files', async () => {
    const names = Array.from({ length: 150 }, (_, i) => `f${i}.webp`);
    let left = [...names];
    const removed: string[] = [];
    const bucket = {
      list: vi.fn(async (path: string) =>
        path === ''
          ? { data: [{ name: 'r1' }], error: null }
          : { data: left.slice(0, 100).map((name) => ({ name })), error: null },
      ),
      remove: vi.fn(async (paths: string[]) => {
        removed.push(...paths);
        left = left.slice(paths.length);
        return { error: null };
      }),
    };
    const client = { storage: { from: () => bucket } } as unknown as Client;
    expect(await removeAllRecipePictures(client)).toBe(true);
    expect(removed).toHaveLength(150);
  });
});

describe('tryLoadResetCounts', () => {
  it('gives null instead of throwing when a count fails', async () => {
    const failing = {
      select: () => ({
        not: () => failing,
        eq: () => failing,
        then: (ok: (v: unknown) => unknown) => ok({ count: null, error: { code: 'x' } }),
      }),
    };
    const client = { from: () => failing } as unknown as Client;
    expect(await tryLoadResetCounts(client)).toBeNull();
  });
});
