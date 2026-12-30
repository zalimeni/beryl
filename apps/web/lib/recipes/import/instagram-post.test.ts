import { describe, expect, it, vi } from 'vitest';
import type { FetchDeps } from '@beryl/core';
import { importRecipe } from './import-recipe';

// Every caption here is made up.
const POST = 'https://www.instagram.com/p/AbCdE12345/';
const SHARED = `${POST}?img_index=3&igsh=abc`;
const BY_MESSAGE = 'Comment GNOCCHI and I will send you the full recipe!';
const RECIPE = [
  'Tomato pasta',
  'Ingredients',
  '200 g spaghetti',
  '2 tbsp olive oil',
  '400 g chopped tomatoes',
  'Method',
  'Cook the pasta.',
].join('\n');

const postPage = (caption: string) =>
  `<meta property="og:description" content="1 likes, 0 comments - cook.example on May 1, 2026: &quot;${caption.replace(
    /\n/g,
    '&#10;',
  )}&quot;.">`;

const BLOG_PAGE = `<script type="application/ld+json">{"@type":"Recipe","name":"Blog soup",
  "recipeIngredient":["1 onion"],"recipeInstructions":"Simmer."}</script>`;

/** A network that answers each address with a page, or a redirect. */
function network(pages: Record<string, string | { to: string }>) {
  const fetched: string[] = [];
  const deps: FetchDeps = {
    fetch: (async (input: string | URL | Request) => {
      const url = String(input);
      fetched.push(url);
      const page = pages[url];
      if (page === undefined) return new Response('', { status: 404 });
      if (typeof page !== 'string') {
        return new Response(null, { status: 302, headers: { location: page.to } });
      }
      return new Response(page, { headers: { 'content-type': 'text/html' } });
    }) as typeof fetch,
    resolve: async () => ['93.184.216.34'],
  };
  return { deps, fetched };
}

describe('importRecipe with an Instagram post', () => {
  it.each([
    ['the plain form', POST],
    ['a query', SHARED],
    ['the reels form', 'https://instagram.com/reels/AbCdE12345'],
    ['the tv form', 'https://www.instagram.com/tv/AbCdE12345/'],
  ])('reads a recipe from the caption with %s', async (_name, typed) => {
    const { deps, fetched } = network({
      [POST]: postPage(RECIPE),
      [POST.replace('/p/', '/reel/')]: postPage(RECIPE),
    });
    const outcome = await importRecipe(typed, deps);
    expect(fetched).toHaveLength(1);
    expect(fetched[0]).not.toContain('?');
    expect(outcome).toMatchObject({
      ok: true,
      host: 'instagram.com',
      values: { title: 'Tomato pasta', sourceName: '@cook.example on Instagram' },
    });
  });

  it.each([
    ['an offer by message', BY_MESSAGE, SHARED, 'recipe-by-message'],
    ['no recipe', 'A sunny day.', POST, 'no-recipe'],
    ['no recipe, several pictures', 'A sunny day.', SHARED, 'recipe-in-images'],
    [
      'a recipe that cannot be read',
      'The full recipe is on the slides.',
      POST,
      'recipe-not-parsed',
    ],
  ])('gives the reason for %s', async (_name, caption, typed, reason) => {
    const { deps } = network({ [POST]: postPage(caption) });
    expect(await importRecipe(typed, deps)).toMatchObject({
      ok: false,
      reason,
      noRecipe: true,
      post: { url: POST, caption },
    });
  });

  it.each([
    ['a sign-in wall', { [POST]: { to: '/accounts/login/' } }, 'login-wall', true],
    ['a page with no caption', { [POST]: '<title>Instagram</title>' }, 'no-caption', true],
    ['a site error', {}, 'http-404', false],
  ])('gives the reason for %s', async (_name, pages, reason, noRecipe) => {
    const { deps } = network({
      'https://www.instagram.com/accounts/login/': '<title>Log in</title>',
      ...(pages as Record<string, string>),
    });
    const outcome = await importRecipe(SHARED, deps);
    expect(outcome).toMatchObject({ ok: false, reason, noRecipe });
  });

  it('says the reason to the person', async () => {
    const { deps } = network({ [POST]: postPage(BY_MESSAGE) });
    expect(await importRecipe(POST, deps)).toMatchObject({
      message: 'The post offers the recipe by message only.',
    });
  });

  it('follows the one recipe link in a caption', async () => {
    const caption = 'Full recipe: https://blog.example/soup';
    const { deps } = network({
      [POST]: postPage(caption),
      'https://blog.example/soup': BLOG_PAGE,
    });
    const outcome = await importRecipe(POST, deps);
    expect(outcome).toMatchObject({
      ok: true,
      values: { title: 'Blog soup', notes: `Saved from Instagram: ${POST}` },
    });
    expect(outcome.ok && outcome.lookupUrls).toContain(POST);
  });

  it('follows a share link to its post', async () => {
    const typed = 'https://www.instagram.com/share/p/ZyXwV98765';
    const { deps } = network({ [typed]: { to: POST }, [POST]: postPage(RECIPE) });
    expect(await importRecipe(typed, deps)).toMatchObject({
      ok: true,
      values: { sourceUrl: POST },
    });
  });

  it('reads the post a sign-in page names in next', async () => {
    const typed = 'https://www.instagram.com/share/p/ZyXwV98765';
    const login = 'https://www.instagram.com/accounts/login/?next=%2Fp%2FAbCdE12345%2F';
    const { deps } = network({
      [typed]: { to: login },
      [login]: '<title>Log in</title>',
      [POST]: postPage(RECIPE),
    });
    expect(await importRecipe(typed, deps)).toMatchObject({
      ok: true,
      values: { sourceUrl: POST },
    });
  });

  it('gives a sign-in wall for a share link with no post to find', async () => {
    const typed = 'https://www.instagram.com/share/p/ZyXwV98765?igsh=abc';
    const login = 'https://www.instagram.com/accounts/login/';
    const { deps } = network({ [typed]: { to: login }, [login]: '<title>Log in</title>' });
    expect(await importRecipe(typed, deps)).toMatchObject({
      ok: false,
      reason: 'login-wall',
      post: { url: 'https://www.instagram.com/share/p/ZyXwV98765' },
    });
  });

  it('leaves a share link that leads nowhere as a page', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const typed = 'https://www.instagram.com/share/p/ZyXwV98765';
    const { deps } = network({ [typed]: '<title>Instagram</title>' });
    const outcome = await importRecipe(typed, deps);
    expect(outcome).toMatchObject({ ok: false, reason: 'no-recipe' });
    expect(outcome).not.toHaveProperty('post');
  });
});
