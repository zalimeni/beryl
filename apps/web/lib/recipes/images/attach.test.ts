import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FetchDeps } from '@beryl/core';
import { fetchRecipeImage } from '@beryl/core';

vi.mock('server-only', () => ({}));
vi.mock('../db', () => ({ createRecipesClient: vi.fn() }));

const { attachRecipeImage, attachRecipeImageBytes } = await import('./attach');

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
