import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FetchDeps } from '@beryl/core';

vi.mock('server-only', () => ({}));
vi.mock('../db', () => ({ createRecipesClient: vi.fn() }));

const { fetchPictureFromLink, removeRecipePicture, replaceRecipePicture, uploadPictureBytes } =
  await import('./replace');

const ID = '00000000-0000-4000-8000-0000000000c1';
const NEW_HASH = 'b'.repeat(64);
const OLD_HASH = 'a'.repeat(64);
const NEW = { main: Buffer.from('m'), thumb: Buffer.from('t'), hash: NEW_HASH };
const OLD_MAIN = `${ID}/${OLD_HASH}.webp`;
const OLD_THUMB = `${ID}/${OLD_HASH}-thumb.webp`;
const NEW_MAIN = `${ID}/${NEW_HASH}.webp`;
const NEW_THUMB = `${ID}/${NEW_HASH}-thumb.webp`;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

interface World {
  row: { image_path: string | null; source_url: string | null } | null;
  files: string[];
  updateError: { code: string; message: string } | null;
  uploadError: unknown;
  updates: unknown[];
  /** Runs right after a successful row change, to simulate a second change. */
  afterUpdate?: () => void;
}

let world: World;
const removed: string[][] = [];

function client() {
  return {
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: world.row, error: null }) }),
      }),
      update: (values: { image_path: string | null }) => {
        let onlyIfNone = false;
        const chain = {
          eq: () => chain,
          is: () => {
            onlyIfNone = true;
            return chain;
          },
          select: async () => {
            world.updates.push(values);
            if (world.updateError) return { data: null, error: world.updateError };
            if (world.row === null) return { data: [], error: null };
            if (onlyIfNone && world.row.image_path !== null) return { data: [], error: null };
            world.row.image_path = values.image_path;
            world.afterUpdate?.();
            return { data: [{ id: ID }], error: null };
          },
        };
        return chain;
      },
    }),
    storage: {
      from: () => ({
        upload: async (path: string) => {
          if (world.uploadError) return { error: world.uploadError };
          world.files.push(path.slice(ID.length + 1));
          return { error: null };
        },
        list: async () => ({ data: world.files.map((name) => ({ name })), error: null }),
        remove: async (paths: string[]) => {
          removed.push(paths);
          world.files = world.files.filter((name) => !paths.includes(`${ID}/${name}`));
          return { error: null };
        },
      }),
    },
  } as never;
}

beforeEach(() => {
  world = {
    row: { image_path: OLD_MAIN, source_url: 'https://recipes.example/pie' },
    files: [`${OLD_HASH}.webp`, `${OLD_HASH}-thumb.webp`],
    updateError: null,
    uploadError: null,
    updates: [],
  };
  removed.length = 0;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('replaceRecipePicture', () => {
  it('points the recipe at the new files and deletes the old ones', async () => {
    expect(await replaceRecipePicture(client(), ID, NEW)).toEqual({ ok: true, path: NEW_MAIN });
    expect(world.row?.image_path).toBe(NEW_MAIN);
    expect(world.files.sort()).toEqual([`${NEW_HASH}-thumb.webp`, `${NEW_HASH}.webp`].sort());
    expect(removed).toEqual([[OLD_MAIN, OLD_THUMB]]);
  });

  it('keeps the same picture when the new one is the same file', async () => {
    world.row!.image_path = NEW_MAIN;
    world.files = [`${NEW_HASH}.webp`, `${NEW_HASH}-thumb.webp`];
    world.uploadError = { message: 'The resource already exists', statusCode: '409' };
    expect((await replaceRecipePicture(client(), ID, NEW)).ok).toBe(true);
    expect(removed).toEqual([]);
    expect(world.files).toHaveLength(2);
  });

  it('leaves the old picture when the upload fails', async () => {
    world.uploadError = { message: 'boom', statusCode: '500' };
    expect(await replaceRecipePicture(client(), ID, NEW)).toEqual({
      ok: false,
      reason: 'store-failed',
    });
    expect(world.row?.image_path).toBe(OLD_MAIN);
    expect(world.files).toContain(`${OLD_HASH}.webp`);
  });

  it('removes only the new files when the row cannot be changed, never the old picture', async () => {
    world.updateError = { code: '42501', message: 'denied' };
    expect(await replaceRecipePicture(client(), ID, NEW)).toEqual({
      ok: false,
      reason: 'store-failed',
    });
    expect(removed).toEqual([[NEW_MAIN, NEW_THUMB]]);
    expect(world.files.sort()).toEqual([`${OLD_HASH}-thumb.webp`, `${OLD_HASH}.webp`].sort());
  });

  it('gives no-recipe for a recipe that cannot be read', async () => {
    world.row = null;
    expect(await replaceRecipePicture(client(), ID, NEW)).toEqual({
      ok: false,
      reason: 'no-recipe',
    });
    expect(world.files).toHaveLength(2);
  });
});

describe('replaceRecipePicture, only if none', () => {
  it('adds a picture to a recipe that has none', async () => {
    world.row!.image_path = null;
    world.files = [];
    expect(await replaceRecipePicture(client(), ID, NEW, { onlyIfNone: true })).toEqual({
      ok: true,
      path: NEW_MAIN,
    });
  });

  it('skips a recipe that already has a picture, without uploading', async () => {
    expect(await replaceRecipePicture(client(), ID, NEW, { onlyIfNone: true })).toEqual({
      ok: false,
      reason: 'has-picture',
    });
    expect(world.files).toHaveLength(2);
  });

  it('keeps a picture added after the check, and removes only the files it created', async () => {
    world.row!.image_path = null;
    world.files = [];
    // Someone adds their own picture between our check and our change.
    const other = `${ID}/${'c'.repeat(64)}.webp`;
    const original = world.row!;
    let reads = 0;
    Object.defineProperty(world, 'row', {
      configurable: true,
      get: () => {
        reads += 1;
        if (reads === 2) original.image_path = other;
        return original;
      },
    });
    const outcome = await replaceRecipePicture(client(), ID, NEW, { onlyIfNone: true });
    expect(outcome).toEqual({ ok: false, reason: 'has-picture' });
    expect(original.image_path).toBe(other);
    expect(removed).toEqual([[NEW_MAIN, NEW_THUMB]]);
  });
});

describe('replaceRecipePicture, concurrent changes', () => {
  it('keeps the files of a picture that landed right after our change', async () => {
    const third = 'c'.repeat(64);
    world.afterUpdate = () => {
      world.row!.image_path = `${ID}/${third}.webp`;
      world.files.push(`${third}.webp`, `${third}-thumb.webp`);
    };
    expect((await replaceRecipePicture(client(), ID, NEW)).ok).toBe(true);
    expect(world.files).toContain(`${third}.webp`);
    expect(world.files).toContain(`${third}-thumb.webp`);
    expect(world.files).not.toContain(`${OLD_HASH}.webp`);
  });
});

describe('removeRecipePicture', () => {
  it('clears the row and deletes every file in the folder', async () => {
    expect(await removeRecipePicture(client(), ID)).toEqual({ ok: true, path: null });
    expect(world.updates).toEqual([{ image_path: null }]);
    expect(world.files).toEqual([]);
  });

  it('keeps the files when the row cannot be changed', async () => {
    world.updateError = { code: '42501', message: 'denied' };
    expect((await removeRecipePicture(client(), ID)).ok).toBe(false);
    expect(world.files).toHaveLength(2);
  });

  it('reports no-recipe when no row changed', async () => {
    world.row = null;
    expect(await removeRecipePicture(client(), ID)).toEqual({ ok: false, reason: 'no-recipe' });
  });
});

const PAGE = '<html><head><meta property="og:image" content="/pie.jpg"></head></html>';

function pageResponse(html: string): Response {
  return new Response(html, { headers: { 'content-type': 'text/html' } });
}

function fetchDeps(overrides: Partial<FetchDeps> = {}): FetchDeps {
  return {
    resolve: async () => ['93.184.216.34'],
    fetch: vi.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith('.jpg')
        ? new Response(JPEG, { headers: { 'content-type': 'image/jpeg' } })
        : pageResponse(PAGE),
    ) as unknown as typeof fetch,
    ...overrides,
  };
}

describe('fetchPictureFromLink', () => {
  const prepare = vi.fn(async () => NEW);

  it('reads the page, fetches its picture, and replaces the old one', async () => {
    const deps = fetchDeps();
    const outcome = await fetchPictureFromLink(client(), ID, { fetchDeps: deps, prepare });
    expect(outcome).toEqual({ ok: true, path: NEW_MAIN });
    expect(prepare).toHaveBeenCalledWith(JPEG);
    const urls = vi.mocked(deps.fetch).mock.calls.map((call) => String(call[0]));
    expect(urls).toEqual(['https://recipes.example/pie', 'https://recipes.example/pie.jpg']);
  });

  it.each([
    ['no link', null],
    ['a link that is not a web address', 'Grandma'],
    ['an http-less address', 'ftp://recipes.example/pie'],
  ])('gives no-link for %s, and fetches nothing', async (_name, source) => {
    world.row!.source_url = source;
    const deps = fetchDeps();
    expect(await fetchPictureFromLink(client(), ID, { fetchDeps: deps, prepare })).toEqual({
      ok: false,
      reason: 'no-link',
    });
    expect(deps.fetch).not.toHaveBeenCalled();
  });

  it('refuses a link that resolves to a private address, through the guarded fetch', async () => {
    const deps = fetchDeps({ resolve: async () => ['10.0.0.5'] });
    expect(await fetchPictureFromLink(client(), ID, { fetchDeps: deps, prepare })).toEqual({
      ok: false,
      reason: 'page',
    });
    expect(deps.fetch).not.toHaveBeenCalled();
    expect(world.files).toHaveLength(2);
  });

  it('refuses a picture address on the page that resolves privately', async () => {
    const resolve = vi.fn(async (host: string) =>
      host === 'recipes.example' ? ['93.184.216.34'] : ['127.0.0.1'],
    );
    const html = '<meta property="og:image" content="https://evil.example/x.jpg">';
    const deps = fetchDeps({
      resolve,
      fetch: vi.fn(async () => pageResponse(html)) as unknown as typeof fetch,
    });
    expect(await fetchPictureFromLink(client(), ID, { fetchDeps: deps, prepare })).toEqual({
      ok: false,
      reason: 'picture',
    });
    expect(deps.fetch).toHaveBeenCalledTimes(1);
  });

  it('says so when the page shows no picture, and keeps the old one', async () => {
    const deps = fetchDeps({
      fetch: vi.fn(async () => pageResponse('<html></html>')) as unknown as typeof fetch,
    });
    expect(await fetchPictureFromLink(client(), ID, { fetchDeps: deps, prepare })).toEqual({
      ok: false,
      reason: 'no-picture-on-page',
    });
    expect(world.row?.image_path).toBe(OLD_MAIN);
  });

  it('with onlyIfNone, skips a recipe that has a picture without fetching anything', async () => {
    const deps = fetchDeps();
    const outcome = await fetchPictureFromLink(
      client(),
      ID,
      { fetchDeps: deps, prepare },
      { onlyIfNone: true },
    );
    expect(outcome).toEqual({ ok: false, reason: 'has-picture' });
    expect(deps.fetch).not.toHaveBeenCalled();
  });

  it('gives unreadable when the bytes cannot be re-encoded', async () => {
    const outcome = await fetchPictureFromLink(client(), ID, {
      fetchDeps: fetchDeps(),
      prepare: async () => null,
    });
    expect(outcome).toEqual({ ok: false, reason: 'unreadable' });
  });
});

describe('uploadPictureBytes', () => {
  it('re-encodes and replaces a real picture', async () => {
    const prepare = vi.fn(async () => NEW);
    expect(await uploadPictureBytes(client(), ID, JPEG, prepare)).toEqual({
      ok: true,
      path: NEW_MAIN,
    });
    expect(prepare).toHaveBeenCalledWith(JPEG);
  });

  it.each([
    ['empty', new Uint8Array(0), 'size'],
    ['over 2 MB', new Uint8Array(2 * 1024 * 1024 + 1), 'size'],
    ['a page named like a picture', new TextEncoder().encode('<html>hello</html>'), 'unreadable'],
    ['SVG', new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'unreadable'],
    ['GIF', new TextEncoder().encode('GIF89a......'), 'unreadable'],
  ])('refuses %s by its content, without touching storage', async (_name, bytes, reason) => {
    const prepare = vi.fn();
    expect(await uploadPictureBytes(client(), ID, bytes, prepare)).toEqual({ ok: false, reason });
    expect(prepare).not.toHaveBeenCalled();
    expect(world.files).toHaveLength(2);
  });

  it('gives unreadable when the picture cannot be decoded', async () => {
    expect(await uploadPictureBytes(client(), ID, JPEG, async () => null)).toEqual({
      ok: false,
      reason: 'unreadable',
    });
  });
});
