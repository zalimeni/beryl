import { describe, expect, it } from 'vitest';
import {
  captionFromInstagramHtml,
  captionToRecipe,
  findCaptionLinks,
  looksLikeIngredient,
  MAX_CAPTION_CHARS,
} from './instagram-caption';

// Synthetic captions and pages only. The page shape follows what a public
// post page served in November 2026 (see docs/recipes.md).

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');

function page(tags: Record<string, string>): string {
  const meta = Object.entries(tags)
    .map(([key, content]) => {
      const attribute = key.startsWith('og:') ? 'property' : 'name';
      return `<meta ${attribute}="${key}" content="${escape(content)}" />`;
    })
    .join('\n');
  return `<!DOCTYPE html><html><head><title>Instagram</title>${meta}</head><body></body></html>`;
}

const RECIPE_CAPTION = [
  'Lemon Garlic Pasta 🍋 ready in 20 minutes!',
  '',
  'Ingredients:',
  '- 200 g spaghetti',
  '• 2 tbsp olive oil',
  '3 garlic cloves, minced',
  '1 lemon, zested',
  'Salt and pepper',
  '',
  'Method:',
  '1. Boil the pasta in salted water.',
  '2. Warm the oil and garlic, then add the lemon.',
  '3. Toss together and serve.',
  '',
  '#pasta #dinner @example.cook',
].join('\n');

describe('captionFromInstagramHtml', () => {
  it.each([
    [
      'og:description with counts',
      page({
        'og:description': `12 likes, 3 comments - example.cook on March 1, 2026: "${RECIPE_CAPTION}". `,
      }),
      RECIPE_CAPTION,
      'example.cook',
    ],
    [
      'description only',
      page({ description: '1,531 likes, 37 comments - a_b.c on May 2, 2025: "Say "hi" twice"' }),
      'Say "hi" twice',
      'a_b.c',
    ],
    [
      'og:title only',
      page({ 'og:title': 'Example Cook on Instagram: "Tea and toast"' }),
      'Tea and toast',
      null,
    ],
    [
      'single quotes and attribute order',
      `<meta content='4 likes, 0 comments - x.y on June 1, 2024: "Hello"' property='og:description'>`,
      'Hello',
      'x.y',
    ],
  ])('reads %s', (_name, html, text, author) => {
    expect(captionFromInstagramHtml(html)).toEqual({ text, author });
  });

  it.each([
    ['a login page', page({ description: 'Create an account or log in to Instagram.' })],
    ['an empty caption', page({ 'og:description': '5 likes, 0 comments - x on May 1, 2025: ""' })],
    ['no meta tags', '<html><head><title>Instagram</title></head></html>'],
    ['not html', 'Not found'],
  ])('gives null for %s', (_name, html) => {
    expect(captionFromInstagramHtml(html)).toBeNull();
  });

  it('caps a long caption', () => {
    const html = page({ 'og:title': `A on Instagram: "${'a'.repeat(MAX_CAPTION_CHARS * 2)}"` });
    expect(captionFromInstagramHtml(html)?.text.length).toBe(MAX_CAPTION_CHARS);
  });

  it('reads a large hostile page quickly', () => {
    const html = '<meta content="'.repeat(50_000) + '<meta ' + 'a="b" '.repeat(50_000);
    const started = performance.now();
    expect(captionFromInstagramHtml(html)).toBeNull();
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe('looksLikeIngredient', () => {
  it.each([
    ['2 cups flour', true],
    ['½ cup milk', true],
    ['3 eggs', true],
    ['1 lb ground beef', true],
    ['Salt and pepper', false],
    ['Olive oil', false],
    ['Serves 4', false],
    ['Bake for 20 minutes at 200C', false],
    ['Preheat the oven to 400F.', false],
    ['1. Boil the pasta.', false],
    ['I made this 3 times this week', false],
    ['Ingredients:', false],
    [`2 cups ${'flour '.repeat(40)}`, false],
  ])('%s is %s', (line, expected) => {
    expect(looksLikeIngredient(line)).toBe(expected);
  });
});

describe('captionToRecipe', () => {
  it('reads a captioned recipe with headings', () => {
    expect(captionToRecipe(RECIPE_CAPTION)).toEqual({
      kind: 'recipe',
      recipe: {
        title: 'Lemon Garlic Pasta 🍋 ready in 20 minutes!',
        ingredients: [
          '200 g spaghetti',
          '2 tbsp olive oil',
          '3 garlic cloves, minced',
          '1 lemon, zested',
          'Salt and pepper',
        ],
        steps: [
          'Boil the pasta in salted water.',
          'Warm the oil and garlic, then add the lemon.',
          'Toss together and serve.',
        ],
      },
    });
  });

  it.each([
    [
      'a run of lines with no headings',
      'Quick pancakes\n2 cups flour\n2 eggs\n1 cup milk\nWhisk and fry in a hot pan.\n#breakfast',
      {
        title: 'Quick pancakes',
        ingredients: ['2 cups flour', '2 eggs', '1 cup milk'],
        steps: ['Whisk and fry in a hot pan.'],
      },
    ],
    [
      'a section header inside a run',
      'Tacos\n1 lb ground beef\n8 tortillas\nFor the salsa:\n3 tomatoes\n1 onion\nCook the beef.',
      {
        title: 'Tacos',
        ingredients: ['1 lb ground beef', '8 tortillas', 'For the salsa:', '3 tomatoes', '1 onion'],
        steps: ['Cook the beef.'],
      },
    ],
    [
      'no intro line, so the fallback title',
      'Ingredients\n2 cups rice\n4 cups water\nDirections\nSimmer for 18 minutes.',
      {
        title: 'Recipe from Instagram',
        ingredients: ['2 cups rice', '4 cups water'],
        steps: ['Simmer for 18 minutes.'],
      },
    ],
    [
      'a long first line, cut at its first sentence',
      `This soup is the best thing I have made all winter. ${'It is warm and kind. '.repeat(5)}\nIngredients:\n1 onion\n2 carrots`,
      {
        title: 'This soup is the best thing I have made all winter.',
        ingredients: ['1 onion', '2 carrots'],
        steps: [],
      },
    ],
    [
      'markup and hidden characters in the caption',
      '<b>Toast</b>​\nIngredients:\n2 slices <i>bread</i>\n1 tbsp butter',
      { title: 'Toast', ingredients: ['2 slices bread', '1 tbsp butter'], steps: [] },
    ],
  ])('reads %s', (_name, caption, recipe) => {
    expect(captionToRecipe(caption)).toEqual({ kind: 'recipe', recipe });
  });

  it('prefers the post title when there is one', () => {
    const reading = captionToRecipe(RECIPE_CAPTION, '  Lemon pasta  ');
    expect(reading.kind === 'recipe' && reading.recipe.title).toBe('Lemon pasta');
  });

  it.each([
    ['a holiday photo', 'Sunset at the beach with the family 🌅 #holiday'],
    ['a link to a blog', 'New on the blog today: cosy soup https://example.com/soup/'],
    ['two ingredient lines with no heading', 'Snack time\n2 apples\n1 tbsp peanut butter'],
    ['an empty caption', ''],
  ])('finds no recipe in %s', (_name, caption) => {
    expect(captionToRecipe(caption)).toEqual({ kind: 'no-recipe' });
  });

  it.each([
    ['link in bio', 'Our favourite curry. Full recipe link in bio'],
    ['an ingredients heading with no list', 'Ingredients: chicken, rice, and love'],
    ['a recipe in words only', 'Recipe: fry an onion, add stock, simmer, blend.'],
    ['one ingredient under a heading', 'Ingredients:\n2 cups flour\nMix it well and bake.'],
  ])('fails for %s', (_name, caption) => {
    expect(captionToRecipe(caption)).toEqual({ kind: 'failed', reason: 'recipe-not-parsed' });
  });

  it.each([
    ['comment and DM', 'Crispy rice bowls! Comment "recipe" and I will DM it to you'],
    ['recipe by message', 'Full recipe sent by DM to everyone who comments below'],
    ['reply for the link', 'Want the recipe? Reply with the word BOWL and get the link'],
  ])('reports recipe by message for %s', (_name, caption) => {
    expect(captionToRecipe(caption)).toEqual({ kind: 'failed', reason: 'recipe-by-message' });
  });

  it('reads a long caption quickly', () => {
    const caption = 'Ingredients:\n' + '2 cups flour\n'.repeat(1000) + 'Mix.\n'.repeat(1000);
    const started = performance.now();
    const reading = captionToRecipe(caption);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(reading.kind === 'recipe' && reading.recipe.ingredients.length).toBeLessThanOrEqual(100);
  });
});

describe('findCaptionLinks', () => {
  it.each<[string, string, string[]]>([
    ['no link', 'Pie night! Recipe on my blog. #pie', []],
    ['link in bio, no link', 'Full recipe: link in bio', []],
    ['one link', 'Recipe at https://example.test/pie', ['https://example.test/pie']],
    [
      'trailing punctuation',
      'Get it here: https://example.test/pie.',
      ['https://example.test/pie'],
    ],
    [
      'several links',
      'Pie https://example.test/pie or tart https://example.test/tart',
      ['https://example.test/pie', 'https://example.test/tart'],
    ],
    [
      'the same link twice',
      'https://example.test/pie then https://example.test/pie#top',
      ['https://example.test/pie'],
    ],
    [
      'Instagram links only',
      'See https://www.instagram.com/p/ABC123/ and https://l.instagram.com/?u=x and https://instagr.am/x',
      [],
    ],
    [
      'Instagram and one other',
      'https://www.instagram.com/example.cook/ https://example.test/pie',
      ['https://example.test/pie'],
    ],
    ['not a web link', 'ftp://example.test/pie javascript:alert(1)', []],
  ])('%s', (_name, caption, expected) => {
    expect(findCaptionLinks(caption)).toEqual(expected);
  });

  it('stops at twenty links', () => {
    const caption = Array.from({ length: 30 }, (_, i) => `https://example.test/${i}`).join(' ');
    expect(findCaptionLinks(caption)).toHaveLength(20);
  });
});
