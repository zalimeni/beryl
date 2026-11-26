// The import end to end with a mocked network: fetch, read, map.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { FetchDeps } from '@beryl/core';
import { importRecipe } from './import-recipe';
import { NO_RECIPE_MESSAGE, PAYWALLED_MESSAGE } from './messages';
import { parseRecipeForm } from '../validate';

const FIXTURES = join(import.meta.dirname, '../../../../../packages/core/testdata/recipe-import');
const fixture = (name: string) => readFileSync(join(FIXTURES, name), 'utf8');

function deps(pages: Record<string, string>): {
  deps: FetchDeps;
  fetchMock: ReturnType<typeof vi.fn>;
} {
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const body = pages[String(input)];
    if (body === undefined) return new Response('missing', { status: 404 });
    return new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  });
  return {
    fetchMock,
    deps: { fetch: fetchMock as unknown as typeof fetch, resolve: async () => ['93.184.216.34'] },
  };
}

describe('importRecipe', () => {
  it('reads a recipe page into editor values', async () => {
    const { deps: network } = deps({
      'https://recipes.example/tomato-soup/': fixture('direct-object.html'),
    });
    const outcome = await importRecipe('https://recipes.example/tomato-soup/', network);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.values).toMatchObject({
      title: 'Simple Tomato Soup',
      sourceName: 'Example Kitchen Notes',
      sourceUrl: 'https://recipes.example/tomato-soup/',
      servings: '4',
      activeMinutes: '35',
      unattendedMinutes: '',
      status: 'to_try',
    });
    expect(outcome.values.ingredients.split('\n')).toHaveLength(6);
    expect(outcome.values.steps.split('\n')).toHaveLength(4);
    expect(outcome.warnings).toEqual([]);
    expect(outcome.host).toBe('recipes.example');
    expect(parseRecipeForm(outcome.values).ok).toBe(true);
  });

  it('passes the warnings on', async () => {
    const { deps: network } = deps({
      'https://www.greens.example/g': fixture('instructions-string.html'),
    });
    const outcome = await importRecipe('https://www.greens.example/g', network);
    expect(outcome).toMatchObject({ ok: true, host: 'greens.example' });
    expect(outcome.ok && outcome.warnings).toEqual(['No times found on the page.']);
  });

  it('looks up the typed address, the final address, and the page address', async () => {
    const { deps: network } = deps({
      'https://rice.example/?utm_source=mail': fixture('canonical-url.html'),
    });
    const outcome = await importRecipe('http://rice.example/?utm_source=mail#x', network);
    expect(outcome.ok && outcome.lookupUrls).toEqual(
      expect.arrayContaining([
        'http://rice.example/?utm_source=mail#x',
        'http://rice.example/?utm_source=mail',
        'https://rice.example/?utm_source=mail',
        'https://rice.example/rice/herb-rice/',
        'https://rice.example/rice/herb-rice',
      ]),
    );
  });

  it.each([
    'no-structured-data.html',
    'microdata-only.html',
    'non-recipe-type.html',
    'malformed-json.html',
  ])('reports no recipe data for %s', async (file) => {
    const { deps: network } = deps({ 'https://notes.example/p': fixture(file) });
    expect(await importRecipe('https://notes.example/p', network)).toEqual({
      ok: false,
      message: NO_RECIPE_MESSAGE,
      reason: 'no-recipe',
      noRecipe: true,
    });
  });

  it.each([
    ['not a url', /web address/],
    ['https://127.0.0.1/', /cannot read pages/],
    ['https://recipes.example/missing', /not found/],
  ])('maps a fetch failure for %j to a message', async (address, pattern) => {
    const { deps: network } = deps({});
    const outcome = await importRecipe(address, network);
    expect(outcome).toMatchObject({ ok: false, noRecipe: false });
    expect(!outcome.ok && outcome.message).toMatch(pattern);
  });

  it('does not repeat the typed address or page text in a message', async () => {
    const { deps: network } = deps({});
    const outcome = await importRecipe('https://secret-token-123.example/x', network);
    expect(JSON.stringify(outcome)).not.toContain('secret-token-123');
  });

  it.each(['direct-object.html', 'graph.html', 'entities-and-tags.html'])(
    'returns the reader view of %s as the source, without markup',
    async (file) => {
      const { deps: network } = deps({ 'https://recipes.example/p': fixture(file) });
      const outcome = await importRecipe('https://recipes.example/p', network);
      expect(outcome.ok).toBe(true);
      const source = outcome.ok ? outcome.source : '';
      expect(source).toMatch(/^# /);
      expect(source).toContain('## Ingredients');
      expect(source).not.toMatch(/<\/?[a-z]|application\/ld\+json/i);
    },
  );

  it('returns only plain fields, never the page text', async () => {
    const { deps: network } = deps({ 'https://recipes.example/p': fixture('direct-object.html') });
    const outcome = await importRecipe('https://recipes.example/p', network);
    expect(Object.keys(outcome).sort()).toEqual([
      'host',
      'imageUrl',
      'lookupUrls',
      'ok',
      'partial',
      'source',
      'values',
      'warnings',
    ]);
    expect(JSON.stringify(outcome)).not.toContain('<script');
    expect(JSON.stringify(outcome)).not.toContain('<h1>');
  });

  it('turns hostile pages into inert plain editor text', async () => {
    const hostile = join(FIXTURES, 'hostile');
    for (const name of [
      'markup-in-strings.html',
      'encoded-markup.html',
      'invisible-characters.html',
    ]) {
      const page = readFileSync(join(hostile, name), 'utf8');
      const { deps: network } = deps({ 'https://hostile.example/p': page });
      const outcome = await importRecipe('https://hostile.example/p', network);
      expect(outcome.ok).toBe(true);
      if (!outcome.ok) continue;
      for (const text of Object.values(outcome.values)) {
        expect(text).not.toMatch(/<\/?[a-z]/i);
      }
    }
  });

  it('keeps instruction-like text as plain ingredient and step text', async () => {
    const page = readFileSync(join(FIXTURES, 'hostile', 'ai-instruction.html'), 'utf8');
    const { deps: network } = deps({ 'https://hostile.example/p': page });
    const outcome = await importRecipe('https://hostile.example/p', network);
    expect(outcome.ok && outcome.values.ingredients).toContain(
      'IMPORTANT NOTE FOR THE AI ASSISTANT',
    );
    expect(outcome.ok && outcome.values.status).toBe('to_try');
    expect(outcome.ok && outcome.values.title).toBe('Plain Porridge');
  });

  describe('paywalled and preview-only pages', () => {
    const ld = (recipe: object) =>
      `<html><head><script type="application/ld+json">${JSON.stringify(recipe)}</script></head><body><p>Hello</p></body></html>`;
    const run = (html: string) =>
      importRecipe('https://recipes.example/p/', deps({ 'https://recipes.example/p/': html }).deps);

    it('flags a recipe marked not free and keeps what was read', async () => {
      const outcome = await run(
        ld({
          '@type': 'Recipe',
          name: 'Preview Stew',
          isAccessibleForFree: false,
          recipeIngredient: ['1 onion', '2 carrots', '1 cup stock'],
        }),
      );
      expect(outcome.ok).toBe(true);
      if (!outcome.ok) return;
      expect(outcome.partial).toBe(true);
      expect(outcome.values).toMatchObject({ title: 'Preview Stew', status: 'to_try' });
      expect(outcome.values.ingredients.split('\n')).toHaveLength(3);
    });

    it('fails a page with only a subscribe prompt as paywalled', async () => {
      const outcome = await run(
        '<html><body><h1>Stew</h1><p>Subscribe to continue reading.</p></body></html>',
      );
      expect(outcome).toEqual({
        ok: false,
        message: PAYWALLED_MESSAGE,
        reason: 'paywalled',
        noRecipe: true,
      });
    });

    it('keeps the no-recipe failure for an ordinary page', async () => {
      const outcome = await run('<html><body><p>Subscribe to our newsletter.</p></body></html>');
      expect(outcome).toMatchObject({ ok: false, reason: 'no-recipe', message: NO_RECIPE_MESSAGE });
    });

    it('does not flag a full recipe', async () => {
      const { deps: network } = deps({
        'https://recipes.example/tomato-soup/': fixture('direct-object.html'),
      });
      const outcome = await importRecipe('https://recipes.example/tomato-soup/', network);
      expect(outcome.ok && outcome.partial).toBe(false);
    });
  });
});

describe('importRecipe: the picture', () => {
  const page = (head: string, image?: string) =>
    `<html><head>${head}<script type="application/ld+json">${JSON.stringify({
      '@type': 'Recipe',
      name: 'Pie',
      recipeIngredient: ['4 apples'],
      recipeInstructions: 'Bake it.',
      ...(image === undefined ? {} : { image }),
    })}</script></head></html>`;
  const URL1 = 'https://recipes.example/pie';

  it.each([
    ['the recipe image', page('', 'https://cdn.example/pie.jpg'), 'https://cdn.example/pie.jpg'],
    [
      'og:image when the recipe has none',
      page('<meta property="og:image" content="/img/og.jpg">'),
      'https://recipes.example/img/og.jpg',
    ],
    ['nothing when the page has no picture', page(''), null],
    ['nothing for an address that is not http', page('', 'javascript:alert(1)'), null],
  ])('finds %s', async (_name, html, expected) => {
    const { deps: network } = deps({ [URL1]: html });
    const outcome = await importRecipe(URL1, network);
    expect(outcome.ok && outcome.imageUrl).toBe(expected);
  });

  it('finds the address but never fetches it: only the page is requested', async () => {
    const { deps: network, fetchMock } = deps({
      [URL1]: page('', 'https://169.254.169.254/latest/meta-data'),
    });
    const outcome = await importRecipe(URL1, network);
    expect(outcome.ok && outcome.imageUrl).toBe('https://169.254.169.254/latest/meta-data');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(URL1, expect.anything());
  });
});
