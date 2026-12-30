import { describe, expect, it } from 'vitest';
import { PAPRIKA_FILE_LIMITS } from './limits';
import { randomBytes } from 'node:crypto';
import type { PaprikaPhoto } from '@beryl/core';
import {
  PHOTO_UPLOAD_MAX_BYTES,
  runPaprikaImport,
  runPaprikaReplace,
  type BatchRequest,
  type BatchResponse,
  type Progress,
} from './run';
import type { BatchOutcome } from './summary';
import { asBlob, buildZip, entryFor } from './test-archive';

const recipe = (n: number) => ({ name: `Recipe ${n}`, ingredients: '1 egg' });
const archive = (count: number, extra: Parameters<typeof buildZip>[0] = []) =>
  asBlob(
    buildZip([
      ...Array.from({ length: count }, (_, i) =>
        entryFor(`R${i + 1}.paprikarecipe`, recipe(i + 1)),
      ),
      ...extra,
    ]),
  );

const outcome = (over: Partial<BatchOutcome> = {}): BatchOutcome => ({
  imported: 0,
  replaced: 0,
  unchanged: 0,
  kept: 0,
  skipped: 0,
  failed: 0,
  needCheck: 0,
  withWarnings: 0,
  asked: [],
  photos: [],
  ...over,
});

const okResponse = (request: BatchRequest): BatchResponse => ({
  ok: true,
  result: outcome({ imported: request.items.length }),
});

async function run(
  file: Blob,
  send: (r: BatchRequest) => Promise<BatchResponse>,
  controller = new AbortController(),
) {
  const progress: Progress[] = [];
  const result = await runPaprikaImport({
    file,
    status: 'keep',
    excludeFromFixtures: true,
    sendBatch: send,
    signal: controller.signal,
    onProgress: (p) => progress.push(p),
  });
  return { result, progress };
}

describe('runPaprikaImport', () => {
  it('reads, sends in batches, and reports progress', async () => {
    const sizes: number[] = [];
    const { result, progress } = await run(archive(35), async (request) => {
      sizes.push(request.items.length);
      expect(request.status).toBe('keep');
      expect(request.excludeFromFixtures).toBe(true);
      return okResponse(request);
    });
    expect(sizes).toEqual([15, 15, 5]);
    expect(result).toMatchObject({
      kind: 'finished',
      outcome: 'done',
      totals: { total: 35, processed: 35, imported: 35 },
    });
    expect(progress[0]).toEqual({ phase: 'reading' });
    expect(progress.at(-1)).toEqual({ phase: 'importing', done: 35, total: 35 });
  });

  it('adds up what the server says', async () => {
    let n = 0;
    const { result } = await run(archive(30), async () => {
      n += 1;
      return {
        ok: true,
        result: outcome({
          imported: 10,
          skipped: n === 1 ? 4 : 0,
          failed: n === 2 ? 1 : 0,
          needCheck: 2,
          withWarnings: 3,
        }),
      };
    });
    expect(result).toMatchObject({
      outcome: 'done',
      totals: { imported: 20, skipped: 4, failed: 1, needCheck: 4, withWarnings: 6 },
    });
  });

  it('stops sending when cancelled, and keeps the counts so far', async () => {
    const controller = new AbortController();
    let sent = 0;
    const { result } = await run(
      archive(60),
      async (request) => {
        sent += 1;
        controller.abort();
        return okResponse(request);
      },
      controller,
    );
    expect(sent).toBe(1);
    expect(result).toMatchObject({
      outcome: 'cancelled',
      totals: { processed: 15, imported: 15, total: 60 },
    });
  });

  it('sends nothing more when cancelled before the first batch', async () => {
    const controller = new AbortController();
    controller.abort();
    let sent = 0;
    const { result } = await run(
      archive(5),
      async (request) => {
        sent += 1;
        return okResponse(request);
      },
      controller,
    );
    expect(sent).toBe(0);
    expect(result).toMatchObject({ outcome: 'cancelled', totals: { processed: 0 } });
  });

  it('ends as interrupted when the server answers with an error', async () => {
    let n = 0;
    const { result } = await run(archive(40), async (request) =>
      ++n === 2 ? { ok: false, message: 'Something went wrong.' } : okResponse(request),
    );
    expect(result).toMatchObject({
      outcome: 'interrupted',
      message: 'Something went wrong.',
      totals: { processed: 15, imported: 15 },
    });
  });

  it('ends as interrupted when a send throws', async () => {
    const { result } = await run(archive(5), async () => {
      throw new Error('offline');
    });
    expect(result).toMatchObject({ outcome: 'interrupted', totals: { processed: 0 } });
  });

  it('sends an unreadable entry as a read failure and goes on', async () => {
    const bad = { name: 'Bad.paprikarecipe', data: new Uint8Array([1, 2, 3]) };
    const seen: BatchRequest['items'] = [];
    await run(archive(1, [bad]), async (request) => {
      seen.push(...request.items);
      return okResponse(request);
    });
    expect(seen.map((item) => ('readError' in item ? item.readError : 'ok'))).toEqual([
      'ok',
      'not-recipe',
    ]);
  });

  it('refuses a file that is not an export, with a plain message', async () => {
    const { result } = await run(asBlob(new TextEncoder().encode('hello')), async (r) =>
      okResponse(r),
    );
    expect(result).toEqual({
      kind: 'refused',
      message: expect.stringContaining('does not look like a Paprika export'),
    });
  });

  it('ends as interrupted, after sending what it had, when the file holds too much data', async () => {
    const sent: number[] = [];
    const result = await runPaprikaImport({
      file: archive(3),
      status: 'keep',
      excludeFromFixtures: false,
      signal: new AbortController().signal,
      onProgress: () => undefined,
      limits: { ...PAPRIKA_FILE_LIMITS, totalJsonBytes: 90 },
      sendBatch: async (request) => {
        sent.push(request.items.length);
        return okResponse(request);
      },
    });
    expect(sent).toEqual([2]);
    expect(result).toMatchObject({
      kind: 'finished',
      outcome: 'interrupted',
      totals: { imported: 2 },
    });
  });
});

const JPEG = [0xff, 0xd8, 0xff, 0xe0, 1, 2, 3];
const withPhoto = (n: number, bytes: number[] = JPEG) => ({
  ...recipe(n),
  photo_data: Buffer.from(bytes).toString('base64'),
});
const photoArchive = (count: number, withPhotos: readonly number[]) =>
  asBlob(
    buildZip(
      Array.from({ length: count }, (_, i) =>
        entryFor(
          `R${i + 1}.paprikarecipe`,
          withPhotos.includes(i + 1) ? withPhoto(i + 1) : recipe(i + 1),
        ),
      ),
    ),
  );

async function runWith(
  file: Blob,
  send: (r: BatchRequest) => Promise<BatchResponse>,
  extra: Partial<Parameters<typeof runPaprikaImport>[0]> = {},
) {
  return runPaprikaImport({
    file,
    status: 'keep',
    excludeFromFixtures: false,
    sendBatch: send,
    signal: new AbortController().signal,
    onProgress: () => undefined,
    ...extra,
  });
}

describe('photos', () => {
  it('sends a photo in its own step, only for the recipes the server asks for', async () => {
    const uploads: Array<[string, number[]]> = [];
    const batches: BatchRequest[] = [];
    const result = await runWith(
      photoArchive(3, [1, 2, 3]),
      async (request) => {
        batches.push(request);
        return {
          ok: true,
          result: outcome({
            imported: 3,
            photos: [
              { position: 1, recipeId: 'r1' },
              { position: 3, recipeId: 'r3' },
            ],
          }),
        };
      },
      {
        sendPhoto: async (id, photo) => {
          uploads.push([id, [...photo.bytes]]);
          return true;
        },
      },
    );
    // The photo never goes in the batch.
    expect(JSON.stringify(batches)).not.toContain('photo');
    expect(uploads).toEqual([
      ['r1', JPEG],
      ['r3', JPEG],
    ]);
    expect(result).toMatchObject({ totals: { photosAdded: 2, photosFailed: 0 } });
  });

  it.each<[string, (id: string, photo: PaprikaPhoto) => Promise<boolean>, number, number]>([
    ['the server refuses it', async () => false, 0, 1],
    [
      'the upload throws',
      async () => {
        throw new Error('offline');
      },
      0,
      1,
    ],
  ])(
    'counts a photo as failed when %s, and carries on',
    async (_name, sendPhoto, added, failed) => {
      const result = await runWith(
        photoArchive(1, [1]),
        async () => ({
          ok: true,
          result: outcome({ imported: 1, photos: [{ position: 1, recipeId: 'r1' }] }),
        }),
        { sendPhoto },
      );
      expect(result).toMatchObject({
        outcome: 'done',
        totals: { imported: 1, photosAdded: added, photosFailed: failed },
      });
    },
  );

  it('makes a large photo smaller first, and gives up when it stays too big or cannot shrink', async () => {
    const big = [...randomBytes(PHOTO_UPLOAD_MAX_BYTES + 1)];
    big.splice(0, 4, ...JPEG.slice(0, 4));
    const file = asBlob(buildZip([entryFor('R1.paprikarecipe', withPhoto(1, big))]));
    const respond = async (): Promise<BatchResponse> => ({
      ok: true,
      result: outcome({ imported: 1, photos: [{ position: 1, recipeId: 'r1' }] }),
    });
    const sent: number[] = [];
    const sendPhoto = async (_id: string, photo: PaprikaPhoto) => {
      sent.push(photo.bytes.length);
      return true;
    };
    const small: PaprikaPhoto = { bytes: new Uint8Array(10), type: 'image/jpeg' };
    const shrunk = await runWith(file, respond, { sendPhoto, shrinkPhoto: async () => small });
    expect(sent).toEqual([10]);
    expect(shrunk).toMatchObject({ totals: { photosAdded: 1 } });

    sent.length = 0;
    const cannot = await runWith(file, respond, { sendPhoto, shrinkPhoto: async () => null });
    const still = await runWith(file, respond, {
      sendPhoto,
      shrinkPhoto: async () => ({ ...small, bytes: new Uint8Array(big) }),
    });
    const none = await runWith(file, respond, { sendPhoto });
    expect(sent).toEqual([]);
    for (const r of [cannot, still, none]) {
      expect(r).toMatchObject({ totals: { photosAdded: 0, photosFailed: 1 } });
    }
  });
});

describe('the review step', () => {
  it('collects the edited recipes the server left alone, once for each saved recipe', async () => {
    const result = await runWith(archive(3), async () => ({
      ok: true,
      result: outcome({
        imported: 1,
        kept: 2,
        asked: [
          { position: 2, recipeId: 'a', title: 'Two' },
          { position: 3, recipeId: 'a', title: 'Two again' },
        ],
      }),
    }));
    expect(result).toMatchObject({
      outcome: 'done',
      totals: { imported: 1, kept: 2 },
      asked: [{ position: 2, recipeId: 'a', title: 'Two' }],
    });
  });

  it('reads the file again for the chosen positions only, marks them, and moves them from kept to replaced', async () => {
    const first = await runWith(archive(6), async () => ({
      ok: true,
      result: outcome({ kept: 6 }),
    }));
    if (first.kind !== 'finished') throw new Error('expected a finished run');
    const seen: Array<[number, boolean | undefined]> = [];
    const second = await runPaprikaReplace({
      file: archive(6),
      status: 'keep',
      excludeFromFixtures: false,
      positions: new Set([2, 5]),
      totals: first.totals,
      signal: new AbortController().signal,
      onProgress: () => undefined,
      sendBatch: async (request) => {
        for (const item of request.items) {
          seen.push([item.position, 'fields' in item ? item.replaceEdited : undefined]);
        }
        return { ok: true, result: outcome({ replaced: request.items.length }) };
      },
    });
    expect(seen).toEqual([
      [2, true],
      [5, true],
    ]);
    expect(second).toMatchObject({ outcome: 'done', totals: { replaced: 2, kept: 4, total: 6 } });
  });
});

describe('carrying on', () => {
  it('sends only what an earlier try did not read, under its run id', async () => {
    const sent: BatchRequest[] = [];
    const progress: Progress[] = [];
    const result = await runPaprikaImport({
      file: archive(20),
      status: 'keep',
      excludeFromFixtures: false,
      signal: new AbortController().signal,
      onProgress: (p) => progress.push(p),
      begin: async ({ total }) => {
        expect(total).toBe(20);
        return { runId: 'run', done: 18 };
      },
      sendBatch: async (request) => {
        sent.push(request);
        return okResponse(request);
      },
    });
    expect(sent.map((r) => [r.runId, r.items.map((item) => item.position)])).toEqual([
      ['run', [19, 20]],
    ]);
    expect(progress.at(-1)).toEqual({ phase: 'importing', done: 20, total: 20 });
    expect(result).toMatchObject({ totals: { total: 20, processed: 20, imported: 2 } });
  });

  it('sends nothing when the file is refused', async () => {
    let sent = 0;
    const result = await runPaprikaImport({
      file: archive(2),
      status: 'keep',
      excludeFromFixtures: false,
      signal: new AbortController().signal,
      onProgress: () => undefined,
      begin: async () => ({ refused: 'Not that file.' }),
      sendBatch: async (request) => {
        sent += 1;
        return okResponse(request);
      },
    });
    expect(result).toEqual({ kind: 'refused', message: 'Not that file.' });
    expect(sent).toBe(0);
  });
});
