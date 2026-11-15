import { describe, expect, it } from 'vitest';
import { PAPRIKA_FILE_LIMITS } from './limits';
import { runPaprikaImport, type BatchRequest, type BatchResponse, type Progress } from './run';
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

const okResponse = (request: BatchRequest): BatchResponse => ({
  ok: true,
  result: { imported: request.items.length, skipped: 0, failed: 0, needCheck: 0, withWarnings: 0 },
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
        result: {
          imported: 10,
          skipped: n === 1 ? 4 : 0,
          failed: n === 2 ? 1 : 0,
          needCheck: 2,
          withWarnings: 3,
        },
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
