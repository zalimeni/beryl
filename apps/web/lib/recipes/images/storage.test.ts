import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { removeRecipeImages, signRecipeImages, uploadRecipeImage, SIGNED_URL_SECONDS } =
  await import('./storage');

const { forgetSignedUrls } = await import('./signed-url-cache');

const ID = '00000000-0000-4000-8000-0000000000c1';
const OTHER = '00000000-0000-4000-8000-0000000000c2';
const HASH = 'a'.repeat(64);
const MAIN = `${ID}/${HASH}.webp`;
const THUMB = `${ID}/${HASH}-thumb.webp`;
const IMAGE = { main: Buffer.from('m'), thumb: Buffer.from('t'), hash: HASH };

type Bucket = {
  upload: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
  list: ReturnType<typeof vi.fn>;
  createSignedUrls: ReturnType<typeof vi.fn>;
};

let bucket: Bucket;
let fromBucket: ReturnType<typeof vi.fn>;
const client = () => ({ storage: { from: fromBucket } }) as never;

beforeEach(() => {
  forgetSignedUrls();
  bucket = {
    upload: vi.fn(async () => ({ error: null })),
    remove: vi.fn(async () => ({ error: null })),
    list: vi.fn(async () => ({ data: [], error: null })),
    createSignedUrls: vi.fn(async () => ({ data: [], error: null })),
  };
  fromBucket = vi.fn(() => bucket);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('uploadRecipeImage', () => {
  it('uploads both files to the private bucket, never overwriting', async () => {
    expect(await uploadRecipeImage(client(), ID, IMAGE)).toBe(MAIN);
    expect(fromBucket).toHaveBeenCalledWith('recipe-images');
    expect(bucket.upload.mock.calls.map((call) => call[0])).toEqual([MAIN, THUMB]);
    for (const call of bucket.upload.mock.calls) {
      expect(call[2]).toMatchObject({ contentType: 'image/webp', upsert: false });
    }
  });

  it.each([
    ['a 409 status', { message: 'x', statusCode: '409' }],
    ['an "already exists" message', { message: 'The resource already exists' }],
  ])('counts %s as stored, because the name holds the hash', async (_name, error) => {
    bucket.upload.mockResolvedValue({ error });
    expect(await uploadRecipeImage(client(), ID, IMAGE)).toBe(MAIN);
  });

  const exists = { error: { message: 'The resource already exists', statusCode: '409' } };
  const boom = { error: { message: 'boom', statusCode: '500' } };

  it.each<[string, unknown[], string[] | null]>([
    ['the thumbnail fails after the page-size file was created', [{ error: null }, boom], [MAIN]],
    ['the thumbnail fails after the page-size file was already there', [exists, boom], null],
    ['the first file fails', [boom], null],
  ])('gives null and removes only what it created when %s', async (_name, answers, removed) => {
    for (const answer of answers) bucket.upload.mockResolvedValueOnce(answer);
    expect(await uploadRecipeImage(client(), ID, IMAGE)).toBeNull();
    if (removed === null) expect(bucket.remove).not.toHaveBeenCalled();
    else expect(bucket.remove).toHaveBeenCalledWith(removed);
  });

  it('does not log the file name or the bytes', async () => {
    bucket.upload.mockResolvedValue({ error: { message: `fail ${MAIN}`, statusCode: '500' } });
    await uploadRecipeImage(client(), ID, IMAGE);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(HASH);
  });
});

describe('removeRecipeImages', () => {
  it('lists the recipe folder and removes every file in it', async () => {
    bucket.list.mockResolvedValue({
      data: [{ name: `${HASH}.webp` }, { name: `${HASH}-thumb.webp` }, { name: 'older.webp' }],
      error: null,
    });
    expect(await removeRecipeImages(client(), ID)).toBe(true);
    expect(bucket.list).toHaveBeenCalledWith(ID, { limit: 100 });
    expect(bucket.remove).toHaveBeenCalledWith([MAIN, THUMB, `${ID}/older.webp`]);
  });

  it('removes nothing from an empty folder', async () => {
    expect(await removeRecipeImages(client(), ID)).toBe(true);
    expect(bucket.remove).not.toHaveBeenCalled();
  });

  it.each([
    [
      'the list fails',
      () => bucket.list.mockResolvedValue({ data: null, error: { message: 'x' } }),
    ],
    [
      'the remove fails',
      () => {
        bucket.list.mockResolvedValue({ data: [{ name: 'a.webp' }], error: null });
        bucket.remove.mockResolvedValue({ error: { message: 'x' } });
      },
    ],
  ])('gives false, not a throw, when %s', async (_name, arrange) => {
    arrange();
    expect(await removeRecipeImages(client(), ID)).toBe(false);
  });
});

describe('signRecipeImages', () => {
  const signed = (path: string) => ({
    path,
    signedUrl: `https://files.invalid/${path}?token=t`,
    error: null,
  });

  it.each([
    ['thumb', THUMB],
    ['main', MAIN],
  ] as const)('signs the %s file with a short expiry, in one call', async (variant, wanted) => {
    bucket.createSignedUrls.mockResolvedValue({ data: [signed(wanted)], error: null });
    const urls = await signRecipeImages(
      client(),
      [
        { id: ID, image_path: MAIN },
        { id: OTHER, image_path: null },
      ],
      variant,
    );
    expect(bucket.createSignedUrls).toHaveBeenCalledTimes(1);
    expect(bucket.createSignedUrls).toHaveBeenCalledWith([wanted], SIGNED_URL_SECONDS);
    expect(urls.get(ID)).toBe(`https://files.invalid/${wanted}?token=t`);
    expect(urls.has(OTHER)).toBe(false);
  });

  it('keeps the expiry at an hour or less', () => {
    expect(SIGNED_URL_SECONDS).toBeLessThanOrEqual(3600);
  });

  it('falls back to the page-size file when a path has no thumbnail', async () => {
    const jpg = `${ID}/${HASH}.jpg`;
    bucket.createSignedUrls.mockResolvedValue({ data: [signed(jpg)], error: null });
    const urls = await signRecipeImages(client(), [{ id: ID, image_path: jpg }], 'thumb');
    expect(bucket.createSignedUrls).toHaveBeenCalledWith([jpg], SIGNED_URL_SECONDS);
    expect(urls.get(ID)).toContain(jpg);
  });

  it('gives the same address again, and signs only the new paths', async () => {
    const otherMain = `${OTHER}/${HASH}.webp`;
    const rows = [{ id: ID, image_path: MAIN }];
    bucket.createSignedUrls.mockResolvedValueOnce({ data: [signed(MAIN)], error: null });
    const first = await signRecipeImages(client(), rows, 'main');
    bucket.createSignedUrls.mockResolvedValueOnce({ data: [signed(otherMain)], error: null });
    const second = await signRecipeImages(
      client(),
      [...rows, { id: OTHER, image_path: otherMain }],
      'main',
    );
    expect(bucket.createSignedUrls).toHaveBeenLastCalledWith([otherMain], SIGNED_URL_SECONDS);
    expect(second.get(ID)).toBe(first.get(ID));
    expect(second.size).toBe(2);
    await signRecipeImages(client(), rows, 'main');
    expect(bucket.createSignedUrls).toHaveBeenCalledTimes(2);
  });

  it('does not call storage when no recipe has a picture', async () => {
    expect((await signRecipeImages(client(), [{ id: ID, image_path: null }], 'thumb')).size).toBe(
      0,
    );
    expect(fromBucket).not.toHaveBeenCalled();
  });

  it.each([
    [
      'the call returns an error',
      () => bucket.createSignedUrls.mockResolvedValue({ data: null, error: { message: 'x' } }),
    ],
    ['the call throws', () => bucket.createSignedUrls.mockRejectedValue(new Error('net'))],
    [
      'one entry has an error',
      () =>
        bucket.createSignedUrls.mockResolvedValue({
          data: [{ path: THUMB, signedUrl: '', error: 'Object not found' }],
          error: null,
        }),
    ],
  ])('gives no address, and does not throw, when %s', async (_name, arrange) => {
    arrange();
    const urls = await signRecipeImages(client(), [{ id: ID, image_path: MAIN }], 'thumb');
    expect(urls.size).toBe(0);
  });
});

describe('removeRecipeImagesExcept', () => {
  it('removes every file in the folder except the kept ones', async () => {
    const { removeRecipeImagesExcept } = await import('./storage');
    bucket.list.mockResolvedValue({
      data: [{ name: `${HASH}.webp` }, { name: `${HASH}-thumb.webp` }, { name: 'older.webp' }],
      error: null,
    });
    expect(await removeRecipeImagesExcept(client(), ID, [MAIN, THUMB])).toBe(true);
    expect(bucket.remove).toHaveBeenCalledWith([`${ID}/older.webp`]);
  });

  it('removes nothing when only kept files are there', async () => {
    const { removeRecipeImagesExcept } = await import('./storage');
    bucket.list.mockResolvedValue({ data: [{ name: `${HASH}.webp` }], error: null });
    expect(await removeRecipeImagesExcept(client(), ID, [MAIN, THUMB])).toBe(true);
    expect(bucket.remove).not.toHaveBeenCalled();
  });

  it('gives false when the list or the removal fails', async () => {
    const { removeRecipeImagesExcept } = await import('./storage');
    bucket.list.mockResolvedValueOnce({ data: null, error: { message: 'x' } });
    expect(await removeRecipeImagesExcept(client(), ID, [])).toBe(false);
    bucket.list.mockResolvedValueOnce({ data: [{ name: 'a.webp' }], error: null });
    bucket.remove.mockResolvedValueOnce({ error: { message: 'x' } });
    expect(await removeRecipeImagesExcept(client(), ID, [])).toBe(false);
  });
});
