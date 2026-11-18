import { describe, expect, it } from 'vitest';
import {
  instagramPostUrlVariants,
  isSavedCollectionsEntry,
  parseInstagramPostUrl,
  pickCollection,
  readInstagramExport,
  type InstagramExportRead,
} from './instagram-export';

// Synthetic exports only. No real export data.

const header = (name: string, label = 'Name') => ({
  title: 'Collection',
  string_map_data: {
    [label]: { value: name },
    'Creation Time': { timestamp: 1700000000 },
  },
});
const post = (href: string, label = 'Name') => ({
  title: 'example.cook',
  string_map_data: {
    [label]: { href, value: 'example.cook' },
    'Added Time': { timestamp: 1700000100 },
  },
});

const P1 = 'https://www.instagram.com/p/AAAAA11111/';
const P2 = 'https://www.instagram.com/reel/BBBBB22222/';
const P3 = 'https://www.instagram.com/p/CCCCC33333/';

function collectionsOf(read: InstagramExportRead) {
  if (read.kind !== 'collections') throw new Error(`expected collections, got ${read.kind}`);
  return read.collections.map((c) => ({ name: c.name, urls: c.posts.map((p) => p.url) }));
}

describe('parseInstagramPostUrl', () => {
  it.each([
    [P1, P1],
    [P2, P2],
    ['https://instagram.com/p/AAAAA11111', P1],
    ['http://m.instagram.com/p/AAAAA11111/?igsh=abc#x', P1],
    ['https://www.instagram.com/example.cook/reel/BBBBB22222/', P2],
    ['  https://www.instagram.com/p/AAAAA11111/  ', P1],
  ])('reads %s', (raw, url) => {
    expect(parseInstagramPostUrl(raw)?.url).toBe(url);
  });

  it.each([
    ['https://www.instagram.com/example.cook/'],
    ['https://www.instagram.com/stories/example.cook/123/'],
    ['https://www.instagram.com/tv/AAAAA11111/'],
    ['https://evil.example/p/AAAAA11111/'],
    ['https://www.instagram.com.evil.example/p/AAAAA11111/'],
    ['https://user:pw@www.instagram.com/p/AAAAA11111/'],
    ['https://www.instagram.com:8443/p/AAAAA11111/'],
    ['javascript:alert(1)'],
    ['https://www.instagram.com/p/a/'],
    ['https://www.instagram.com/p/AAAA%2F1111/'],
    ['not a link'],
    [`https://www.instagram.com/p/${'A'.repeat(600)}/`],
  ])('refuses %s', (raw) => {
    expect(parseInstagramPostUrl(raw)).toBeNull();
  });

  it('gives both link forms for a post', () => {
    const link = parseInstagramPostUrl(P2);
    expect(link && instagramPostUrlVariants(link)).toEqual([
      'https://www.instagram.com/p/BBBBB22222/',
      P2,
    ]);
  });
});

describe('isSavedCollectionsEntry', () => {
  it.each([
    ['your_instagram_activity/saved/saved_collections.json', true],
    ['saved/saved_collections.json', true],
    ['saved_collections.json', true],
    ['Saved/SAVED_COLLECTIONS.JSON', true],
    ['your_instagram_activity/saved/saved_posts.json', false],
    ['__MACOSX/saved/saved_collections.json', false],
    ['saved/saved_collections.json.bak', false],
  ])('%s is %s', (name, expected) => {
    expect(isSavedCollectionsEntry(name)).toBe(expected);
  });
});

describe('readInstagramExport', () => {
  it.each([
    [
      'current layout, two collections',
      {
        saved_saved_collections: [
          header('Recipes'),
          post(P1),
          post(P2),
          header('Travel'),
          post(P3),
        ],
      },
      [
        { name: 'Recipes', urls: [P1, P2] },
        { name: 'Travel', urls: [P3] },
      ],
    ],
    [
      'older lowercase labels',
      {
        saved_saved_collections: [header('Dinners', 'name'), post(P1, 'shared by')],
      },
      [{ name: 'Dinners', urls: [P1] }],
    ],
    [
      'labels in another language',
      {
        saved_saved_collections: [header('Recettes', 'Nom'), post(P1, 'Nom')],
      },
      [{ name: 'Recettes', urls: [P1] }],
    ],
    [
      'empty collection, duplicate post, posts before any header, bad rows',
      {
        saved_saved_collections: [
          post(P3),
          header('Empty'),
          header('Recipes'),
          post(P1),
          post(P1),
          post('https://evil.example/p/AAAAA11111/'),
          null,
          'text',
          { title: 'x' },
          { string_map_data: { Name: { value: '   ' } } },
        ],
      },
      [
        { name: 'Empty', urls: [] },
        { name: 'Recipes', urls: [P1] },
      ],
    ],
    [
      'hidden characters in a name',
      { saved_saved_collections: [header('Re​cipes\u0007  for  tea')] },
      [{ name: 'Recipes for tea', urls: [] }],
    ],
  ])('reads %s', (_name, json, expected) => {
    expect(collectionsOf(readInstagramExport(json))).toEqual(expected);
  });

  it.each([
    ['saved posts file', { saved_saved_media: [] }, 'saved-posts-only'],
    ['other object', { likes_media_likes: [] }, 'unknown'],
    ['array', [], 'unknown'],
    ['null', null, 'unknown'],
    ['string', 'saved_saved_collections', 'unknown'],
  ])('tells a %s apart', (_name, json, kind) => {
    expect(readInstagramExport(json).kind).toBe(kind);
  });

  it('reads a large file quickly and caps the rows', () => {
    const rows: unknown[] = [header('Big')];
    for (let i = 0; i < 60_000; i += 1) {
      rows.push(post(`https://www.instagram.com/p/C${String(i).padStart(9, '0')}/`));
    }
    const started = performance.now();
    const [big] = collectionsOf(readInstagramExport({ saved_saved_collections: rows }));
    expect(performance.now() - started).toBeLessThan(1000);
    expect(big?.urls.length).toBe(49_999);
  });
});

describe('pickCollection', () => {
  const read = readInstagramExport({
    saved_saved_collections: [
      header('Recipes'),
      post(P1),
      header('Travel'),
      post(P3),
      header('RECIPES'),
      post(P2),
      post(P1),
    ],
  });
  const collections = read.kind === 'collections' ? read.collections : [];

  it.each([['recipes'], ['  Recipes '], ['RECIPES']])(
    'matches %j without regard to case',
    (name) => {
      const pick = pickCollection(collections, name);
      expect(pick.ok && pick.posts.map((p) => p.url)).toEqual([P1, P2]);
    },
  );

  it.each([['Puddings'], [''], ['Recipe']])('lists the names when %j matches none', (name) => {
    expect(pickCollection(collections, name)).toEqual({
      ok: false,
      names: ['Recipes', 'Travel', 'RECIPES'],
    });
  });
});
