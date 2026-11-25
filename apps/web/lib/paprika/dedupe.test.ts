import { describe, expect, it } from 'vitest';
import { chunkByLength, ilikeListValue, KnownRecipes, titleKey } from './dedupe';

const saved = [
  {
    title: 'Lemon Soup',
    source_name: 'Example Kitchen',
    source_url: 'https://recipes.example/lemon-soup',
  },
  { title: 'Plain Rice', source_name: null, source_url: null },
];

describe('KnownRecipes', () => {
  const known = new KnownRecipes(saved);

  it.each([
    [
      'the same source address',
      'Another Name',
      'Other',
      'https://recipes.example/lemon-soup',
      true,
    ],
    ['the address with a trailing slash', 'x', null, 'https://recipes.example/lemon-soup/', true],
    ['the same title and source name', 'Lemon Soup', 'Example Kitchen', null, true],
    [
      'the title and name in other case and spacing',
      '  lemon   SOUP ',
      'example kitchen',
      null,
      true,
    ],
    ['the same title and no source, as saved', 'Plain Rice', null, null, true],
    ['an empty source name as none', 'Plain Rice', '', null, true],
    ['the same title with a different source name', 'Lemon Soup', 'Another Site', null, false],
    ['the same title with a source name where none was saved', 'Plain Rice', 'Book', null, false],
    [
      'a different address and a different title',
      'Bean Stew',
      'Example Kitchen',
      'https://recipes.example/beans',
      false,
    ],
    ['no address and no match', 'Bean Stew', null, null, false],
  ])('%s', (_label, title, source, url, expected) => {
    expect(known.has(title, source, url)).toBe(expected);
  });

  it('remembers what is added, so a repeat in the same file is skipped', () => {
    const fresh = new KnownRecipes();
    expect(fresh.has('New', null, 'https://a.example/x')).toBe(false);
    fresh.add('New', null, 'https://a.example/x');
    expect(fresh.has('New', null, null)).toBe(true);
    expect(fresh.has('Other', null, 'https://a.example/x/')).toBe(true);
  });

  it('does not treat an empty address as a match', () => {
    const fresh = new KnownRecipes([{ title: 'A', source_name: null, source_url: '' }]);
    expect(fresh.has('B', null, '')).toBe(false);
  });
});

describe('KnownRecipes.find', () => {
  const recipe = (id: string) => ({ id }) as never;
  const known = new KnownRecipes([
    {
      title: 'Lemon Soup',
      source_name: 'Example Kitchen',
      source_url: 'https://recipes.example/lemon-soup',
      existing: recipe('a'),
    },
    { title: 'Plain Rice', source_name: null, source_url: null, existing: recipe('b') },
    { title: 'Plain Rice', source_name: null, source_url: null, existing: recipe('c') },
  ]);

  it.each<[string, [string, string | null, string | null], unknown]>([
    ['nothing saved', ['Bean Stew', null, null], { kind: 'none' }],
    [
      'one saved recipe by address',
      ['Other', null, 'https://recipes.example/lemon-soup/'],
      { kind: 'saved', recipe: { id: 'a' } },
    ],
    [
      'one saved recipe by title and source',
      ['lemon soup', 'example kitchen', null],
      { kind: 'saved', recipe: { id: 'a' } },
    ],
    ['two saved recipes with one key', ['Plain Rice', null, null], { kind: 'ambiguous' }],
  ])('%s', (_name, [title, source, url], expected) => {
    expect(known.find(title, source, url)).toEqual(expected);
  });

  it('prefers the address over a title that matches another recipe', () => {
    expect(known.find('Plain Rice', null, 'https://recipes.example/lemon-soup')).toEqual({
      kind: 'saved',
      recipe: { id: 'a' },
    });
  });

  it('reports a recipe added in this run as seen, and a replaced one beside its saved row as ambiguous', () => {
    const fresh = new KnownRecipes([
      { title: 'A', source_name: null, source_url: null, existing: recipe('x') },
    ]);
    fresh.add('New', null, null);
    fresh.add('A', null, null);
    expect(fresh.find('New', null, null)).toEqual({ kind: 'seen' });
    expect(fresh.find('A', null, null)).toEqual({ kind: 'ambiguous' });
  });
});

describe('KnownRecipes.find title fallback', () => {
  const recipe = (id: string) => ({ id }) as never;
  const entry = (url: string | null) =>
    new KnownRecipes([
      { title: 'Soup', source_name: 'Site', source_url: url, existing: recipe('a') },
    ]);

  it.each<[string, string | null, string | null, string]>([
    ['both have addresses and they differ', 'https://a.example/x', 'https://b.example/y', 'none'],
    ['the saved recipe has no address', null, 'https://b.example/y', 'saved'],
    ['the draft has no address', 'https://a.example/x', null, 'saved'],
    ['neither has an address', null, null, 'saved'],
    ['both have the same address', 'https://a.example/x', 'https://a.example/x/', 'saved'],
  ])('when %s: %s', (_name, savedUrl, draftUrl, kind) => {
    expect(entry(savedUrl).find('Soup', 'Site', draftUrl).kind).toBe(kind);
  });
});

describe('titleKey', () => {
  it('ignores case and spacing only', () => {
    expect(titleKey(' A  b ', ' C ')).toBe(titleKey('a b', 'c'));
    expect(titleKey('a b', 'c')).not.toBe(titleKey('ab', 'c'));
  });
});

describe('chunkByLength', () => {
  it('keeps order and loses nothing', () => {
    const values = ['aaaa', 'bbbb', 'cc', 'dddddd', 'e'];
    const chunks = chunkByLength(values, 8);
    expect(chunks).toEqual([['aaaa', 'bbbb'], ['cc', 'dddddd'], ['e']]);
    expect(chunks.flat()).toEqual(values);
  });

  it('puts a long value alone', () => {
    expect(chunkByLength(['x'.repeat(50), 'y'], 10)).toEqual([['x'.repeat(50)], ['y']]);
  });

  it('gives no groups for no values', () => {
    expect(chunkByLength([], 10)).toEqual([]);
  });
});

describe('ilikeListValue', () => {
  it.each([
    ['Lemon Soup', '"Lemon Soup"'],
    ['Salt, Pepper', '"Salt, Pepper"'],
    ['100% Beef_Stew', '"100\\\\% Beef\\\\_Stew"'],
    ['The "Best" Pie', '"The \\"Best\\" Pie"'],
    ['Back\\slash', '"Back\\\\\\\\slash"'],
    ['Fish (baked)', '"Fish (baked)"'],
  ])('quotes %j', (title, expected) => {
    expect(ilikeListValue(title)).toBe(expected);
  });
});
