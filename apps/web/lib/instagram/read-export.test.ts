import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { asBlob, buildZip, type TestEntry } from '../paprika/test-archive';
import { describeExportFailure, readInstagramExportFile, type ExportFailure } from './read-export';

// Synthetic exports only. No real export data.

const COLLECTIONS = {
  saved_saved_collections: [
    { title: 'Collection', string_map_data: { Name: { value: 'Recipes' } } },
    {
      title: 'example.cook',
      string_map_data: {
        Name: { href: 'https://www.instagram.com/p/AAAAA11111/', value: 'example.cook' },
      },
    },
  ],
};
const NEW_SHAPE = [
  {
    timestamp: 1700000000,
    media: [],
    label_values: [
      { label: 'Name', value: 'Recipes' },
      { label: 'Update time', timestamp_value: 1700000100 },
      {
        title: 'Saved',
        dict: [
          {
            title: '',
            dict: [
              {
                label: 'URL',
                value: 'https://www.instagram.com/p/AAAAA11111/',
                href: 'https://www.instagram.com/p/AAAAA11111/',
              },
            ],
          },
        ],
      },
    ],
  },
];
const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const stored = (name: string, data: Uint8Array): TestEntry => ({ name, data });
const deflated = (name: string, data: Uint8Array): TestEntry => ({
  name,
  method: 8,
  data: new Uint8Array(deflateRawSync(data)),
});
const zip = (...entries: TestEntry[]) => asBlob(buildZip(entries));

describe('readInstagramExportFile', () => {
  it.each([
    [
      'a current zip, deflated',
      zip(
        stored('your_instagram_activity/likes/liked_posts.json', json({})),
        deflated('your_instagram_activity/saved/saved_collections.json', json(COLLECTIONS)),
      ),
    ],
    ['an older zip, stored', zip(stored('saved/saved_collections.json', json(COLLECTIONS)))],
    ['the JSON file alone', asBlob(json(COLLECTIONS))],
    ['the new shape alone', asBlob(json(NEW_SHAPE))],
    [
      'a new-shape zip, deflated',
      zip(
        stored('your_instagram_activity/saved/saved_posts.json', json({ saved_saved_media: [] })),
        deflated('your_instagram_activity/saved/saved_collections.json', json(NEW_SHAPE)),
      ),
    ],
    [
      'a new-shape zip under another folder',
      zip(deflated('export-2026/deep/path/saved/saved_collections.json', json(NEW_SHAPE))),
    ],
  ])('reads %s', async (_name, file) => {
    const read = await readInstagramExportFile(file);
    expect(read.ok && read.collections.map((c) => [c.name, c.posts.length])).toEqual([
      ['Recipes', 1],
    ]);
  });

  const bomb = new Uint8Array(30 * 1024 * 1024).fill(32);
  it.each<[string, Blob, ExportFailure]>([
    ['an empty file', asBlob(new Uint8Array()), 'not-export'],
    ['a text file', asBlob(new TextEncoder().encode('hello')), 'not-export'],
    ['other JSON', asBlob(json({ likes_media_likes: [] })), 'not-export'],
    ['saved posts alone', asBlob(json({ saved_saved_media: [] })), 'saved-posts-only'],
    [
      'a zip with saved posts only',
      zip(stored('your_instagram_activity/saved/saved_posts.json', json({}))),
      'saved-posts-only',
    ],
    ['a zip with no saved files', zip(stored('a.json', json({}))), 'no-collections-file'],
    [
      'an encrypted entry',
      zip({ name: 'saved/saved_collections.json', data: json(COLLECTIONS), encrypted: true }),
      'encrypted',
    ],
    ['a zip bomb', zip(deflated('saved/saved_collections.json', bomb)), 'ratio'],
    ['a JSON file over the cap', asBlob(bomb), 'too-large'],
    ['deep JSON', asBlob(new TextEncoder().encode('['.repeat(60) + ']'.repeat(60))), 'too-deep'],
    ['a damaged zip', asBlob(new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3])), 'not-export'],
  ])('refuses %s', async (_name, file, failure) => {
    expect(await readInstagramExportFile(file)).toEqual({ ok: false, failure });
  });

  it.each<[ExportFailure]>([['not-export'], ['saved-posts-only'], ['browser']])(
    'has a plain message for %s',
    (failure) => {
      expect(describeExportFailure(failure)).toMatch(/^[A-Z].*\.$/);
    },
  );
});
