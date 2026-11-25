import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FetchDeps } from '@beryl/core';
import { fetchRecipeImage } from '@beryl/core';

vi.mock('server-only', () => ({}));
vi.mock('../db', () => ({ createRecipesClient: vi.fn() }));

const { attachRecipeImage, attachRecipeImageBytes, storeAndLinkWith } = await import('./attach');

const ID = '00000000-0000-4000-8000-0000000000c1';
const PREPARED = { main: Buffer.from('m'), thumb: Buffer.from('t'), hash: 'a'.repeat(64) };
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const SOURCE = 'https://cdn.example/pie.jpg';

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

function deps(overrides: Record<string, unknown> = {}) {
  return {
    fetchImage: vi.fn(async () => ({
      ok: true as const,
      bytes: JPEG,
      type: 'image/jpeg' as const,
      finalUrl: SOURCE,
    })),
    prepare: vi.fn(async () => PREPARED),
    store: vi.fn(async (recipeId: string) => `${recipeId}/${PREPARED.hash}.webp`),
    ...overrides,
  };
}

describe('attachRecipeImage', () => {
  it('fetches, re-encodes, stores, and gives the path', async () => {
    const d = deps();
    expect(await attachRecipeImage(ID, SOURCE, d)).toEqual({
      ok: true,
      path: `${ID}/${PREPARED.hash}.webp`,
    });
    expect(d.fetchImage).toHaveBeenCalledWith(SOURCE);
    expect(d.prepare).toHaveBeenCalledWith(JPEG);
    expect(d.store).toHaveBeenCalledWith(ID, PREPARED, {});
  });

  it.each([
    ['blocked', { kind: 'blocked' }],
    ['not-image', { kind: 'not-image' }],
    ['too-large', { kind: 'too-large' }],
    ['timeout', { kind: 'timeout' }],
    ['http-error', { kind: 'http-error', status: 404 }],
  ])('gives the reason %s and stores nothing when the fetch fails', async (reason, failure) => {
    const d = deps({ fetchImage: vi.fn(async () => ({ ok: false, failure })) });
    expect(await attachRecipeImage(ID, SOURCE, d)).toEqual({ ok: false, reason });
    expect(d.prepare).not.toHaveBeenCalled();
    expect(d.store).not.toHaveBeenCalled();
  });

  it('gives "unreadable" when the bytes cannot be re-encoded', async () => {
    const d = deps({ prepare: vi.fn(async () => null) });
    expect(await attachRecipeImage(ID, SOURCE, d)).toEqual({ ok: false, reason: 'unreadable' });
    expect(d.store).not.toHaveBeenCalled();
  });

  it('gives "store-failed" when storing fails', async () => {
    const d = deps({ store: vi.fn(async () => null) });
    expect(await attachRecipeImage(ID, SOURCE, d)).toEqual({ ok: false, reason: 'store-failed' });
  });

  it.each([
    ['the fetch', { fetchImage: vi.fn(async () => Promise.reject(new Error('net'))) }],
    ['the re-encode', { prepare: vi.fn(async () => Promise.reject(new Error('sharp'))) }],
    ['the store', { store: vi.fn(async () => Promise.reject(new Error('db'))) }],
  ])('does not throw when %s throws', async (_name, overrides) => {
    expect(await attachRecipeImage(ID, SOURCE, deps(overrides))).toEqual({
      ok: false,
      reason: 'error',
    });
  });

  it.each([[''], ['   '], ['\n']])('does nothing for an empty address (%j)', async (address) => {
    const d = deps();
    expect(await attachRecipeImage(ID, address, d)).toEqual({ ok: false, reason: 'no-address' });
    expect(d.fetchImage).not.toHaveBeenCalled();
  });

  it('never logs the address', async () => {
    const d = deps({ fetchImage: vi.fn(async () => Promise.reject(new Error(SOURCE))) });
    await attachRecipeImage(ID, SOURCE, d);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('cdn.example');
  });
});

describe('with the real guarded fetch', () => {
  // A form field can be edited, so the address is hostile input. These run the
  // real fetchRecipeImage against a fake network.
  const network = (resolve: FetchDeps['resolve'] = async () => ['93.184.216.34']) => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(JPEG, { status: 200 }));
    const fetchDeps: FetchDeps = { fetch: fetchMock as unknown as typeof fetch, resolve };
    const d = deps({ fetchImage: (url: string) => fetchRecipeImage(url, fetchDeps) });
    return { d, fetchMock };
  };

  it.each([
    ['an IP literal', 'https://10.0.0.1/a.jpg'],
    ['the metadata address', 'https://169.254.169.254/latest'],
    ['localhost', 'https://localhost/a.jpg'],
    ['a file address', 'file:///etc/passwd'],
    ['a javascript address', 'javascript:alert(1)'],
    ['an address with credentials', 'https://user:pw@cdn.example/a.jpg'],
  ])('refuses %s without a request', async (_name, address) => {
    const { d, fetchMock } = network();
    const result = await attachRecipeImage(ID, address, d);
    expect(result.ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(d.store).not.toHaveBeenCalled();
  });

  it('refuses a name that resolves to a private address, without a request', async () => {
    const { d, fetchMock } = network(async () => ['192.168.1.20']);
    expect(await attachRecipeImage(ID, SOURCE, d)).toEqual({ ok: false, reason: 'blocked' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('attachRecipeImageBytes', () => {
  const bytes = JPEG;

  it('re-encodes the bytes and stores them for a recipe with no picture', async () => {
    const d = deps({ hasNoPicture: vi.fn(async () => true) });
    expect(await attachRecipeImageBytes(ID, bytes, d)).toEqual({
      ok: true,
      path: `${ID}/${PREPARED.hash}.webp`,
    });
    expect(d.store).toHaveBeenCalledWith(ID, PREPARED, { onlyIfNone: true });
  });

  it('leaves a recipe that has a picture alone', async () => {
    const d = deps({ hasNoPicture: vi.fn(async () => false) });
    expect(await attachRecipeImageBytes(ID, bytes, d)).toEqual({
      ok: false,
      reason: 'has-picture',
    });
    expect(d.prepare).not.toHaveBeenCalled();
    expect(d.store).not.toHaveBeenCalled();
  });

  it.each<[string, Uint8Array, string]>([
    ['empty', new Uint8Array(), 'size'],
    ['not a picture', new Uint8Array([1, 2, 3, 4, 5, 6, 7]), 'unreadable'],
    ['a GIF', new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0]), 'unreadable'],
  ])('refuses bytes that are %s, and stores nothing', async (_name, input, reason) => {
    const d = deps({ hasNoPicture: vi.fn(async () => true) });
    expect(await attachRecipeImageBytes(ID, input, d)).toEqual({ ok: false, reason });
    expect(d.store).not.toHaveBeenCalled();
  });

  it.each([
    ['prepare cannot read it', { prepare: vi.fn(async () => null) }, 'unreadable'],
    ['the store fails', { store: vi.fn(async () => null) }, 'store-failed'],
    ['the store throws', { store: vi.fn(async () => Promise.reject(new Error('db'))) }, 'error'],
  ])('gives a reason when %s', async (_name, over, reason) => {
    const d = deps({ hasNoPicture: vi.fn(async () => true), ...over });
    expect(await attachRecipeImageBytes(ID, bytes, d)).toEqual({ ok: false, reason });
  });
});

describe('attachRecipeImage with onlyIfNone', () => {
  it('does not even fetch when the recipe has a picture', async () => {
    const d = deps({ hasNoPicture: vi.fn(async () => false) });
    expect(await attachRecipeImage(ID, SOURCE, d, { onlyIfNone: true })).toEqual({
      ok: false,
      reason: 'has-picture',
    });
    expect(d.fetchImage).not.toHaveBeenCalled();
  });

  it('stores with the flag when the recipe has none', async () => {
    const d = deps({ hasNoPicture: vi.fn(async () => true) });
    await attachRecipeImage(ID, SOURCE, d, { onlyIfNone: true });
    expect(d.store).toHaveBeenCalledWith(ID, PREPARED, { onlyIfNone: true });
  });
});

describe('storeAndLinkWith cleanup', () => {
  const MAIN = `${ID}/${PREPARED.hash}.webp`;
  const THUMB = `${ID}/${PREPARED.hash}-thumb.webp`;
  const exists = { error: { message: 'The resource already exists', statusCode: '409' } };

  // A fake client: the update matches `linked` rows, and the recipe's image_path is `current`.
  function fake(opts: { uploads: unknown[]; linked: number; current: string | null | 'error' }) {
    const remove = vi.fn(async () => ({ error: null }));
    const upload = vi.fn(async () => ({ error: null }));
    for (const answer of opts.uploads) upload.mockResolvedValueOnce(answer as never);
    const update = {
      eq: () => update,
      is: () => update,
      select: async () => ({
        data: Array.from({ length: opts.linked }, () => ({ id: ID })),
        error: null,
      }),
    };
    const read = {
      eq: () => read,
      maybeSingle: async () =>
        opts.current === 'error'
          ? { data: null, error: { code: 'x', message: 'x' } }
          : { data: { image_path: opts.current }, error: null },
    };
    const client = {
      storage: {
        from: () => ({ upload, remove, list: vi.fn(async () => ({ data: [], error: null })) }),
      },
      from: () => ({ update: () => update, select: () => read }),
    };
    return { client: client as never, remove };
  }

  it.each<[string, Parameters<typeof fake>[0], string[] | null]>([
    [
      'it created both files and the recipe has no picture',
      { uploads: [], linked: 0, current: null },
      [MAIN, THUMB],
    ],
    [
      'the recipe already points at the same picture, so nothing it found is removed',
      { uploads: [exists, exists], linked: 0, current: MAIN },
      null,
    ],
    [
      'the upload found the files already present',
      { uploads: [exists, exists], linked: 0, current: `${ID}/other.webp` },
      null,
    ],
    [
      'it created only the thumbnail, and the recipe points at another picture',
      { uploads: [exists, { error: null }], linked: 0, current: `${ID}/other.webp` },
      [THUMB],
    ],
    [
      'it created a file the recipe now points at',
      { uploads: [], linked: 0, current: THUMB },
      [MAIN],
    ],
    ['the current picture cannot be read', { uploads: [], linked: 0, current: 'error' }, null],
  ])('on a failed link, removes only files that are safe when %s', async (_name, opts, removed) => {
    const { client, remove } = fake(opts);
    expect(await storeAndLinkWith(client, ID, PREPARED, { onlyIfNone: true })).toBeNull();
    if (removed === null) expect(remove).not.toHaveBeenCalled();
    else expect(remove).toHaveBeenCalledWith(removed);
  });

  it('gives the path and removes nothing when the link works', async () => {
    const { client, remove } = fake({ uploads: [], linked: 1, current: null });
    expect(await storeAndLinkWith(client, ID, PREPARED, { onlyIfNone: true })).toBe(MAIN);
    expect(remove).not.toHaveBeenCalled();
  });
});
