import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readImportParams, readPrefillUrl } from './params';

const ID = '0b9e6b70-8d3f-4a43-9a53-2a8f0b6f3c11';

describe('readPrefillUrl', () => {
  it('keeps a good https address', () => {
    expect(readPrefillUrl('https://example.com/recipes/soup')).toBe(
      'https://example.com/recipes/soup',
    );
  });

  it('keeps the query, and drops the fragment', () => {
    expect(readPrefillUrl('https://example.com/r?id=4#top')).toBe('https://example.com/r?id=4');
  });

  it('upgrades http to https, as the import does', () => {
    expect(readPrefillUrl('http://example.com/r')).toBe('https://example.com/r');
  });

  it('trims spaces and line breaks', () => {
    expect(readPrefillUrl('  https://example.com/r\n')).toBe('https://example.com/r');
  });

  it('uses the first value of a repeated parameter', () => {
    expect(readPrefillUrl(['https://example.com/a', 'https://example.com/b'])).toBe(
      'https://example.com/a',
    );
  });

  it.each([
    undefined,
    '',
    '   ',
    'not a link',
    'example.com/recipe',
    'ftp://example.com/r',
    'javascript:alert(1)',
    'data:text/html,<b>x</b>',
    'file:///etc/passwd',
    'https://user:pass@example.com/',
    'https://example.com:8443/',
    'https://localhost/r',
    'https://intranet/r',
    'https://printer.local/r',
    'https://127.0.0.1/r',
    'https://[::1]/r',
    'https://169.254.169.254/latest/meta-data',
    `https://example.com/${'a'.repeat(2100)}`,
  ])('ignores %j without a message', (value) => {
    expect(readPrefillUrl(value)).toBe('');
  });
});

describe('readImportParams only', () => {
  it.each([
    [{ only: ID }, ID],
    [{ only: [ID, 'x'] }, ID],
    [{ only: 'x" onfocus="y' }, null],
    [{}, null],
  ])('reads %j', (params, expected) => {
    expect(readImportParams(params).onlyRecipeId).toBe(expected);
  });
});

describe('readImportParams', () => {
  it('reads all three parameters', () => {
    expect(readImportParams({ url: 'https://example.com/r', recipe: ID, limit: '30' })).toEqual({
      prefillUrl: 'https://example.com/r',
      pinnedRecipeId: ID,
      onlyRecipeId: null,
      limit: 30,
    });
  });

  it('uses defaults when there are none', () => {
    expect(readImportParams({})).toEqual({
      prefillUrl: '',
      pinnedRecipeId: null,
      onlyRecipeId: null,
      limit: 10,
    });
  });

  it('ignores a recipe that is not an id', () => {
    expect(readImportParams({ recipe: 'x" onfocus="y' }).pinnedRecipeId).toBeNull();
    expect(readImportParams({ recipe: '' }).pinnedRecipeId).toBeNull();
  });

  it('ignores a bad address and still reads the rest', () => {
    expect(readImportParams({ url: 'javascript:alert(1)', recipe: ID })).toMatchObject({
      prefillUrl: '',
      pinnedRecipeId: ID,
    });
  });
});

// A link must fill the field and nothing more. A fetch starts only when the
// person presses the button, because it reads a page from the server for them.
describe('no fetch from the address', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reading a good address never calls fetch', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    readPrefillUrl('https://example.com/recipes/soup');
    readImportParams({ url: 'https://example.com/recipes/soup', recipe: ID, limit: '20' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('the page and its reading code do not import the fetching code', () => {
    const files = [
      'app/(app)/import/page.tsx',
      'lib/import/params.ts',
      'lib/nav/redirects.ts',
      'app/(app)/attention/page.tsx',
      'app/(app)/recipes/import/page.tsx',
    ];
    for (const file of files) {
      const source = readFileSync(join(__dirname, '../..', file), 'utf8');
      expect(source, file).not.toMatch(
        /import-recipe|fetch-page|node-deps|importRecipe|importRecipeAction/,
      );
      expect(source, file).not.toMatch(/\bfetch\s*\(/);
    }
  });

  it('the page reads the address only to start the field, and the action is the one fetch', () => {
    const form = readFileSync(join(__dirname, '../../app/(app)/import/import-form.tsx'), 'utf8');
    // The action runs on submit through a form, never on load.
    expect(form).toMatch(/useActionState\(importRecipeAction/);
    expect(form).not.toMatch(/useEffect/);
    expect(form).not.toMatch(/requestSubmit|\.submit\(/);
  });
});
