import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { PaprikaReadError } from './bounded';
import { PAPRIKA_FILE_LIMITS } from './limits';
import { openPaprikaFile, recipeEntries, type EntryResult } from './read-file';
import { asBlob, buildZip, entryFor, recipeGzip } from './test-archive';

const soup = { name: 'Soup', ingredients: '1 cup water', photo_data: 'QUJD'.repeat(1000) };
const toast = { name: 'Toast', ingredients: '2 slices bread' };

async function collect(file: Blob, limits = PAPRIKA_FILE_LIMITS): Promise<EntryResult[]> {
  const source = await openPaprikaFile(file, limits);
  const out: EntryResult[] = [];
  for await (const result of source.entries()) out.push(result);
  return out;
}

const failure = async (file: Blob, limits = PAPRIKA_FILE_LIMITS) =>
  openPaprikaFile(file, limits).then(
    () => null,
    (error: unknown) => (error instanceof PaprikaReadError ? error.failure : 'other'),
  );

describe('a .paprikarecipes zip', () => {
  it.each([
    ['stored', 0],
    ['deflated', 8],
  ] as const)('reads %s entries in order', async (_label, method) => {
    const zip = buildZip([
      entryFor('Soup.paprikarecipe', soup, method),
      entryFor('Toast.paprikarecipe', toast, method),
    ]);
    const source = await openPaprikaFile(asBlob(zip));
    expect(source.total).toBe(2);
    const results = await collect(asBlob(zip));
    expect(results.map((r) => r.ok && r.fields.name)).toEqual(['Soup', 'Toast']);
    expect(results.map((r) => r.position)).toEqual([1, 2]);
  });

  it('drops the photo as soon as the entry is read', async () => {
    const [result] = await collect(asBlob(buildZip([entryFor('Soup.paprikarecipe', soup)])));
    expect(JSON.stringify(result)).not.toContain('QUJD');
  });

  it('hands on a usable photo beside the fields, and null for anything else', async () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64');
    const results = await collect(
      asBlob(
        buildZip([
          entryFor('A.paprikarecipe', { name: 'A', photo_data: jpeg }),
          entryFor('B.paprikarecipe', { name: 'B' }),
          entryFor('C.paprikarecipe', soup),
        ]),
      ),
    );
    expect(results.map((r) => r.ok && r.photo?.type)).toEqual(['image/jpeg', undefined, undefined]);
    expect(results.map((r) => r.ok && r.photo === null)).toEqual([false, true, true]);
  });

  it.each<[string, number[], number[]]>([
    ['one place', [2], [2]],
    ['two places', [3, 1], [1, 3]],
    ['a place that is not there', [9], []],
  ])('reads only %s when asked, and keeps the file positions', async (_name, only, expected) => {
    const zip = buildZip([1, 2, 3].map((n) => entryFor(`R${n}.paprikarecipe`, { name: `R${n}` })));
    const source = await openPaprikaFile(asBlob(zip));
    const positions: number[] = [];
    for await (const result of source.entries(new Set(only))) positions.push(result.position);
    expect(positions).toEqual(expected);
  });

  it('skips folders, macOS metadata, and other files', () => {
    const entries = [
      'Soup.paprikarecipe',
      'folder/',
      '__MACOSX/._Soup.paprikarecipe',
      'sub/._Toast.paprikarecipe',
      'index.html',
      'Toast.PAPRIKARECIPE',
    ].map((name) => ({
      name,
      method: 0,
      compressedSize: 0,
      size: 0,
      localOffset: 0,
      encrypted: false,
    }));
    expect(recipeEntries(entries).map((e) => e.name)).toEqual([
      'Soup.paprikarecipe',
      'Toast.PAPRIKARECIPE',
    ]);
  });

  it('reads past a zip comment', async () => {
    const zip = buildZip([entryFor('Soup.paprikarecipe', soup)], 'made by a test');
    expect((await collect(asBlob(zip)))[0]?.ok).toBe(true);
  });

  it('reports a corrupt entry and carries on', async () => {
    const zip = buildZip([
      {
        name: 'Bad.paprikarecipe',
        data: new Uint8Array([0x1f, 0x8b, 8, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9]),
      },
      entryFor('Toast.paprikarecipe', toast),
    ]);
    const results = await collect(asBlob(zip));
    expect(results[0]).toEqual({ ok: false, position: 1, failure: 'corrupt' });
    expect(results[1]?.ok).toBe(true);
  });

  it('reports an entry that is not gzip', async () => {
    const zip = buildZip([
      { name: 'Text.paprikarecipe', data: new TextEncoder().encode('{"name":"x"}') },
    ]);
    expect((await collect(asBlob(zip)))[0]).toEqual({
      ok: false,
      position: 1,
      failure: 'not-recipe',
    });
  });

  it.each([
    ['text that is not JSON', 'not json at all'],
    ['a JSON list', '[1,2]'],
    ['a JSON string', '"hello"'],
  ])('reports gzip that holds %s', async (_label, text) => {
    const zip = buildZip([
      { name: 'A.paprikarecipe', data: new Uint8Array(gzipSync(Buffer.from(text))) },
    ]);
    const [result] = await collect(asBlob(zip));
    expect(result?.ok).toBe(false);
  });

  it('reports invalid UTF-8', async () => {
    const zip = buildZip([
      {
        name: 'A.paprikarecipe',
        data: new Uint8Array(gzipSync(Buffer.from([0x7b, 0xff, 0xfe, 0x7d]))),
      },
    ]);
    expect((await collect(asBlob(zip)))[0]).toEqual({ ok: false, position: 1, failure: 'corrupt' });
  });

  it('reports JSON nested too deeply', async () => {
    const deep = `{"name":"A","x":${'['.repeat(80)}${']'.repeat(80)}}`;
    const zip = buildZip([
      { name: 'A.paprikarecipe', data: new Uint8Array(gzipSync(Buffer.from(deep))) },
    ]);
    expect((await collect(asBlob(zip)))[0]).toEqual({
      ok: false,
      position: 1,
      failure: 'too-deep',
    });
  });

  it('reports an encrypted entry and an unknown method', async () => {
    const base = entryFor('A.paprikarecipe', toast);
    const zip = buildZip([
      { ...base, encrypted: true },
      { ...base, method: 9 as 0 },
    ]);
    const results = await collect(asBlob(zip));
    expect(results.map((r) => !r.ok && r.failure)).toEqual(['encrypted', 'unsupported']);
  });

  it('refuses an entry over the size cap and carries on', async () => {
    const big = { name: 'Big', notes: 'x'.repeat(3000) };
    const zip = buildZip([
      entryFor('Big.paprikarecipe', big),
      entryFor('Toast.paprikarecipe', toast),
    ]);
    const limits = { ...PAPRIKA_FILE_LIMITS, entryJsonBytes: 1000, ratioGraceBytes: 10_000_000 };
    const results = await collect(asBlob(zip), limits);
    expect(results[0]).toEqual({ ok: false, position: 1, failure: 'entry-too-large' });
    expect(results[1]?.ok).toBe(true);
  });

  it('refuses a packed entry over the packed cap', async () => {
    const zip = buildZip([entryFor('A.paprikarecipe', toast)]);
    const results = await collect(asBlob(zip), {
      ...PAPRIKA_FILE_LIMITS,
      entryCompressedBytes: 10,
    });
    expect(results[0]).toEqual({ ok: false, position: 1, failure: 'entry-too-large' });
  });

  it('stops a zip bomb by ratio before it is fully unpacked', async () => {
    // Four megabytes of one letter packs to a few kilobytes.
    const bomb = { name: 'Bomb', notes: 'a'.repeat(4_000_000) };
    const zip = buildZip([
      entryFor('Bomb.paprikarecipe', bomb),
      entryFor('Toast.paprikarecipe', toast),
    ]);
    const results = await collect(asBlob(zip));
    expect(results[0]).toEqual({ ok: false, position: 1, failure: 'ratio' });
    expect(results[1]?.ok).toBe(true);
  });

  it('stops the whole file when all the JSON together is too much', async () => {
    const zip = buildZip([entryFor('A.paprikarecipe', toast), entryFor('B.paprikarecipe', toast)]);
    const source = await openPaprikaFile(asBlob(zip), {
      ...PAPRIKA_FILE_LIMITS,
      totalJsonBytes: 60,
    });
    const seen: boolean[] = [];
    await expect(
      (async () => {
        for await (const result of source.entries()) seen.push(result.ok);
      })(),
    ).rejects.toMatchObject({ failure: 'total-too-large' });
    expect(seen).toEqual([true]);
  });

  it('refuses more recipes than the limit', async () => {
    const zip = buildZip([
      entryFor('A.paprikarecipe', toast),
      entryFor('B.paprikarecipe', toast),
      entryFor('C.paprikarecipe', toast),
    ]);
    expect(await failure(asBlob(zip), { ...PAPRIKA_FILE_LIMITS, recipes: 2 })).toBe(
      'too-many-recipes',
    );
    expect(await failure(asBlob(zip), { ...PAPRIKA_FILE_LIMITS, directoryRecords: 2 })).toBe(
      'too-many-recipes',
    );
  });

  it('refuses a file over the size cap', async () => {
    const zip = buildZip([entryFor('A.paprikarecipe', toast)]);
    expect(await failure(asBlob(zip), { ...PAPRIKA_FILE_LIMITS, fileBytes: 50 })).toBe(
      'file-too-large',
    );
  });

  it('refuses a zip with no recipes', async () => {
    expect(await failure(asBlob(buildZip([{ name: 'index.html', data: new Uint8Array(3) }])))).toBe(
      'no-recipes',
    );
    expect(await failure(asBlob(buildZip([])))).toBe('no-recipes');
  });

  it('refuses entries whose data overlap', async () => {
    const zip = buildZip([entryFor('A.paprikarecipe', toast), entryFor('B.paprikarecipe', toast)]);
    // Point the second directory record at the first entry's data.
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    const end = zip.length - 22;
    const directoryOffset = view.getUint32(end + 16, true);
    const secondRecord = directoryOffset + 46 + 'A.paprikarecipe'.length;
    view.setUint32(secondRecord + 42, 0, true);
    expect(await failure(asBlob(zip))).toBe('corrupt');
  });

  it('refuses a damaged directory', async () => {
    const zip = buildZip([entryFor('A.paprikarecipe', toast)]);
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    const directoryOffset = view.getUint32(zip.length - 22 + 16, true);
    view.setUint32(directoryOffset, 0, true);
    expect(await failure(asBlob(zip))).toBe('corrupt');
  });

  it('refuses a directory that points past the file', async () => {
    const zip = buildZip([entryFor('A.paprikarecipe', toast)]);
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    view.setUint32(zip.length - 22 + 16, 0x7fffffff, true);
    expect(await failure(asBlob(zip))).toBe('corrupt');
  });

  it('refuses the zip64 marker', async () => {
    const zip = buildZip([entryFor('A.paprikarecipe', toast)]);
    new DataView(zip.buffer, zip.byteOffset, zip.byteLength).setUint32(
      zip.length - 22 + 16,
      0xffffffff,
      true,
    );
    expect(await failure(asBlob(zip))).toBe('unsupported');
  });
});

describe('a single .paprikarecipe', () => {
  it('reads one gzip recipe', async () => {
    const source = await openPaprikaFile(asBlob(recipeGzip(soup)));
    expect(source.total).toBe(1);
    const results = await collect(asBlob(recipeGzip(soup)));
    expect(results[0]?.ok && results[0].fields.name).toBe('Soup');
    expect(JSON.stringify(results)).not.toContain('QUJD');
  });

  it('reports a damaged one', async () => {
    const bytes = recipeGzip(soup).slice(0, 20);
    expect((await collect(asBlob(bytes)))[0]).toEqual({
      ok: false,
      position: 1,
      failure: 'corrupt',
    });
  });

  it('stops a bomb', async () => {
    const bomb = recipeGzip({ name: 'Bomb', notes: 'a'.repeat(4_000_000) });
    expect((await collect(asBlob(bomb)))[0]).toEqual({ ok: false, position: 1, failure: 'ratio' });
  });
});

describe('other files', () => {
  it.each([
    ['text', new TextEncoder().encode('{"name":"Soup"}')],
    ['a png header', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0])],
  ])('refuses %s', async (_label, bytes) => {
    expect(await failure(asBlob(bytes))).toBe('not-paprika');
  });

  it('refuses an empty file', async () => {
    expect(await failure(asBlob(new Uint8Array(0)))).toBe('not-paprika');
  });
});
