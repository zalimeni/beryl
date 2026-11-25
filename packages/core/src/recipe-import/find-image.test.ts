import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findRecipeImageUrl, webImageAddress } from './find-image';

const PAGE = 'https://recipes.example/soup/';

/** A page with a Recipe node whose `image` is the given JSON, and optional head markup. */
function page(image: unknown, head = ''): string {
  const recipe = {
    '@context': 'https://schema.org',
    '@type': 'Recipe',
    name: 'Soup',
    recipeIngredient: ['1 onion'],
    ...(image === undefined ? {} : { image }),
  };
  return `<html><head>${head}<script type="application/ld+json">${JSON.stringify(recipe)}</script></head></html>`;
}

describe('Recipe.image', () => {
  const cases: Array<[string, unknown, string | null]> = [
    ['a string', 'https://cdn.example/a.jpg', 'https://cdn.example/a.jpg'],
    [
      'a list of strings, the first one',
      ['https://cdn.example/a.jpg', 'https://cdn.example/b.jpg'],
      'https://cdn.example/a.jpg',
    ],
    [
      'an ImageObject with url',
      { '@type': 'ImageObject', url: 'https://cdn.example/a.png' },
      'https://cdn.example/a.png',
    ],
    [
      'an ImageObject with only contentUrl',
      { '@type': 'ImageObject', contentUrl: 'https://cdn.example/c.webp' },
      'https://cdn.example/c.webp',
    ],
    ['a list of ImageObjects', [{ url: 'https://cdn.example/a.jpg' }], 'https://cdn.example/a.jpg'],
    ['a relative address', '/img/a.jpg', 'https://recipes.example/img/a.jpg'],
    ['a protocol-relative address', '//cdn.example/a.jpg', 'https://cdn.example/a.jpg'],
    ['an http address, kept as written', 'http://cdn.example/a.jpg', 'http://cdn.example/a.jpg'],
    ['a fragment, dropped', 'https://cdn.example/a.jpg#x', 'https://cdn.example/a.jpg'],
    [
      'entities in the address',
      'https://cdn.example/a.jpg?w=1&amp;h=2',
      'https://cdn.example/a.jpg?w=1&h=2',
    ],
    [
      'a bad first entry, then a good one',
      ['javascript:alert(1)', 'https://cdn.example/a.jpg'],
      'https://cdn.example/a.jpg',
    ],
    ['a data address', 'data:image/png;base64,AAAA', null],
    ['a javascript address', 'javascript:alert(1)', null],
    ['a file address', 'file:///etc/passwd', null],
    ['an address with credentials', 'https://user:pass@cdn.example/a.jpg', null],
    ['an empty string', '', null],
    ['a number', 12, null],
    ['an object with no address', { '@type': 'ImageObject', width: 10 }, null],
    ['an address over 2000 characters', `https://cdn.example/${'a'.repeat(2000)}.jpg`, null],
  ];

  it.each(cases)('reads %s', (_name, image, expected) => {
    expect(findRecipeImageUrl(page(image), PAGE)).toBe(expected);
  });

  it('follows an @id reference to an ImageObject in the graph', () => {
    const graph = {
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'ImageObject', '@id': '#hero', url: 'https://cdn.example/hero.jpg' },
        {
          '@type': 'Recipe',
          name: 'Soup',
          recipeIngredient: ['1 onion'],
          image: { '@id': '#hero' },
        },
      ],
    };
    const html = `<script type="application/ld+json">${JSON.stringify(graph)}</script>`;
    expect(findRecipeImageUrl(html, PAGE)).toBe('https://cdn.example/hero.jpg');
  });

  it('does not loop on a reference to itself', () => {
    const graph = {
      '@graph': [
        { '@type': 'ImageObject', '@id': '#a', url: { '@id': '#a' }, contentUrl: { '@id': '#a' } },
        { '@type': 'Recipe', name: 'Soup', recipeIngredient: ['1 onion'], image: { '@id': '#a' } },
      ],
    };
    const html = `<script type="application/ld+json">${JSON.stringify(graph)}</script>`;
    expect(findRecipeImageUrl(html, PAGE)).toBeNull();
  });

  it('reads the image of the recipe the import reads, not an earlier node with no ingredients', () => {
    const html = `<script type="application/ld+json">${JSON.stringify([
      { '@type': 'Recipe', name: 'Teaser', image: 'https://cdn.example/teaser.jpg' },
      {
        '@type': 'Recipe',
        name: 'Soup',
        recipeIngredient: ['1 onion'],
        image: 'https://cdn.example/soup.jpg',
      },
    ])}</script>`;
    expect(findRecipeImageUrl(html, PAGE)).toBe('https://cdn.example/soup.jpg');
  });
});

describe('meta tags', () => {
  const og = (content: string) => `<meta property="og:image" content="${content}">`;
  const cases: Array<[string, string, string | null]> = [
    [
      'og:image when the recipe has no image',
      page(undefined, og('https://cdn.example/og.jpg')),
      'https://cdn.example/og.jpg',
    ],
    [
      'og:image with the attributes the other way round',
      page(undefined, '<meta content="https://cdn.example/og.jpg" property="og:image"/>'),
      'https://cdn.example/og.jpg',
    ],
    [
      'og:image written with name=',
      page(undefined, '<meta name="og:image" content="https://cdn.example/og.jpg">'),
      'https://cdn.example/og.jpg',
    ],
    [
      'single quotes and upper case',
      page(undefined, "<META PROPERTY='OG:IMAGE' CONTENT='https://cdn.example/og.jpg'>"),
      'https://cdn.example/og.jpg',
    ],
    [
      'a relative og:image',
      page(undefined, og('/img/og.jpg')),
      'https://recipes.example/img/og.jpg',
    ],
    [
      'og:image:secure_url',
      page(undefined, '<meta property="og:image:secure_url" content="https://cdn.example/s.jpg">'),
      'https://cdn.example/s.jpg',
    ],
    [
      'twitter:image as a last resort',
      page(undefined, '<meta name="twitter:image" content="https://cdn.example/t.jpg">'),
      'https://cdn.example/t.jpg',
    ],
    [
      'og:image before twitter:image',
      page(
        undefined,
        '<meta name="twitter:image" content="https://cdn.example/t.jpg">' +
          og('https://cdn.example/og.jpg'),
      ),
      'https://cdn.example/og.jpg',
    ],
    [
      'the recipe image before og:image',
      page('https://cdn.example/r.jpg', og('https://cdn.example/og.jpg')),
      'https://cdn.example/r.jpg',
    ],
    [
      'a bad og:image, then twitter:image',
      page(
        undefined,
        og('javascript:alert(1)') +
          '<meta name="twitter:image" content="https://cdn.example/t.jpg">',
      ),
      'https://cdn.example/t.jpg',
    ],
    [
      'a meta tag in a comment',
      page(undefined, `<!-- ${og('https://cdn.example/no.jpg')} -->`),
      null,
    ],
    [
      'a meta tag inside a script string',
      page(undefined, `<script>var x = '${og('https://cdn.example/no.jpg')}';</script>`),
      null,
    ],
    ['a meta tag with no content', page(undefined, '<meta property="og:image">'), null],
    ['no picture anywhere', page(undefined), null],
    ['a page that is not html at all', 'plain text', null],
  ];
  it.each(cases)('%s', (_name, html, expected) => {
    expect(findRecipeImageUrl(html, PAGE)).toBe(expected);
  });

  it('works on a page with no recipe data, from og:image alone', () => {
    expect(findRecipeImageUrl(`<head>${og('https://cdn.example/og.jpg')}</head>`, PAGE)).toBe(
      'https://cdn.example/og.jpg',
    );
  });

  it('stays quick on a hostile page', () => {
    const html = `<meta ${'a="'.repeat(50_000)}`;
    const started = Date.now();
    expect(findRecipeImageUrl(html, PAGE)).toBeNull();
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('webImageAddress', () => {
  it.each([
    ['https://a.example/x.jpg', 'https://a.example/x.jpg'],
    ['  https://a.example/x.jpg  ', 'https://a.example/x.jpg'],
    ['ftp://a.example/x.jpg', null],
    [null, null],
    [undefined, null],
  ])('%s gives %s', (value, expected) => {
    expect(webImageAddress(value, PAGE)).toBe(expected);
  });
});

describe('the real page structures', () => {
  // Counts only. Each folder holds anonymized pages; every one has a picture.
  const base = join(import.meta.dirname, '../../testdata/recipe-import');
  it.each([
    ['real-structures', 43],
    ['real-structures-2', 45],
  ])('%s: a picture address on %i of %i pages, all http or https', (folder, expected) => {
    const dir = join(base, folder);
    const files = readdirSync(dir).filter((name) => name.endsWith('.html'));
    const found = files
      .map((file) => findRecipeImageUrl(readFileSync(join(dir, file), 'utf8'), PAGE))
      .filter((address): address is string => address !== null);
    expect(files).toHaveLength(expected);
    expect(found).toHaveLength(expected);
    expect(found.every((address) => /^https?:\/\//.test(address))).toBe(true);
  });
});
