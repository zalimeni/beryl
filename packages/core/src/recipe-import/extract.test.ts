import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractRecipeFromHtml } from './extract';
import type { ExtractedRecipe } from './types';

const FIXTURES = join(import.meta.dirname, '../../testdata/recipe-import');
const load = (name: string): string => readFileSync(join(FIXTURES, name), 'utf8');

const NO_TIMES = 'No times found on the page.';

interface Case {
  file: string;
  url: string;
  expected: Omit<ExtractedRecipe, 'warnings'> & { warnings: string[] };
}

const cases: Case[] = [
  {
    file: 'direct-object.html',
    url: 'https://recipes.example/tomato-soup/',
    expected: {
      title: 'Simple Tomato Soup',
      sourceName: 'Example Kitchen Notes',
      sourceUrl: 'https://recipes.example/tomato-soup/',
      author: 'Sample Cook',
      servings: 4,
      activeMinutes: 35,
      ingredients: [
        '2 tbsp olive oil',
        '1 onion, diced',
        '2 cloves garlic, minced',
        '1 can (28 oz) crushed tomatoes',
        '2 cups vegetable stock',
        '1/2 tsp salt',
      ],
      steps: [
        'Warm the oil in a pot over medium heat.',
        'Cook the onion and garlic until soft.',
        'Add the tomatoes and stock. Simmer for 20 minutes.',
        'Blend until smooth and season with salt.',
      ],
      warnings: [],
    },
  },
  {
    file: 'graph.html',
    url: 'https://pantry.example/lentil-stew/',
    expected: {
      title: 'Lentil Stew',
      sourceName: 'Example Pantry',
      sourceUrl: 'https://pantry.example/lentil-stew/',
      author: 'Sample Author',
      servings: 6,
      activeMinutes: 55,
      ingredients: [
        '1 cup brown lentils, rinsed',
        '1 carrot, chopped',
        '1 celery stalk, chopped',
        '4 cups water',
        '1 bay leaf',
      ],
      steps: [
        'Put everything in a large pot.',
        'Simmer until the lentils are tender, about 40 minutes.',
      ],
      warnings: [],
    },
  },
  {
    file: 'top-level-array.html',
    url: 'https://breakfast.example/oat-pancakes',
    expected: {
      title: 'Oat Pancakes',
      sourceName: 'Sample Breakfast Site',
      sourceUrl: 'https://breakfast.example/oat-pancakes',
      author: null,
      servings: 8,
      activeMinutes: 20,
      ingredients: ['1 cup rolled oats', '1 cup milk', '1 egg', '1 tsp baking powder'],
      steps: [
        'Mix everything and rest for 5 minutes. Cook spoonfuls in a hot pan until golden on both sides.',
      ],
      warnings: ['Only a total time was found. It is used as active time.'],
    },
  },
  {
    file: 'type-array.html',
    url: 'https://weeknight.example/rice-and-beans',
    expected: {
      title: 'Rice and Beans',
      sourceName: 'Sample Weeknight Cooking',
      sourceUrl: 'https://weeknight.example/rice-and-beans',
      author: null,
      servings: 4,
      activeMinutes: 35,
      ingredients: ['1 cup long-grain rice', '1 can black beans, drained', '1 tsp cumin'],
      steps: ['Cook the rice in 2 cups of water.', 'Warm the beans with the cumin.'],
      warnings: [],
    },
  },
  {
    file: 'howto-sections.html',
    url: 'https://baking.example/berry-cake',
    expected: {
      title: 'Layered Berry Cake',
      // No publisher or site on the page, so the host names the source.
      sourceName: 'baking.example',
      sourceUrl: 'https://baking.example/berry-cake',
      author: null,
      servings: 12,
      activeMinutes: 75,
      ingredients: ['Cake:', '2 cups flour', '1 cup sugar', 'Filling:', '2 cups mixed berries'],
      steps: [
        'Mix the flour and sugar.',
        'Bake for 45 minutes.',
        'Spread the berries between the layers.',
      ],
      warnings: [],
    },
  },
  {
    file: 'instructions-string.html',
    url: 'https://www.greens.example/garlic-greens',
    expected: {
      title: 'Garlic Greens',
      sourceName: 'greens.example',
      sourceUrl: 'https://www.greens.example/garlic-greens',
      author: null,
      servings: 2,
      activeMinutes: null,
      ingredients: ['1 bunch kale', '3 cloves garlic', '1 tbsp oil'],
      steps: [
        'Wash and chop the kale.',
        'Fry the garlic in the oil.',
        'Add the kale and cook until wilted.',
        'Serve right away.',
      ],
      warnings: [NO_TIMES],
    },
  },
  {
    file: 'main-entity.html',
    url: 'https://salads.example/cucumber/',
    expected: {
      title: 'Cucumber Salad',
      sourceName: 'salads.example',
      sourceUrl: 'https://salads.example/cucumber/',
      author: null,
      servings: 2,
      activeMinutes: null,
      ingredients: ['2 cucumbers, sliced', '1 tbsp vinegar', '1 pinch salt'],
      steps: ['Toss everything together.', 'Chill for 10 minutes.'],
      warnings: [NO_TIMES],
    },
  },
  {
    file: 'main-entity-of-page.html',
    url: 'https://fruit.example/baked-apples',
    expected: {
      title: 'Baked Apples',
      sourceName: 'fruit.example',
      sourceUrl: 'https://fruit.example/baked-apples',
      author: null,
      servings: 4,
      activeMinutes: 65,
      ingredients: ['4 apples, cored', '2 tbsp brown sugar', '1 tsp cinnamon'],
      steps: ['Fill the apples and bake at 180 C for 1 hour.'],
      warnings: ['Only a total time was found. It is used as active time.'],
    },
  },
  {
    file: 'yield-and-total-time.html',
    url: 'https://chili.example/slow-bean-chili',
    expected: {
      title: 'Slow Bean Chili',
      sourceName: 'chili.example',
      sourceUrl: 'https://chili.example/slow-bean-chili',
      author: null,
      servings: 10,
      activeMinutes: 1590,
      ingredients: ['2 cans kidney beans', '1 can tomatoes', '1 tbsp chili powder'],
      steps: ['Combine and cook on low.'],
      warnings: ['Only a total time was found. It is used as active time.'],
    },
  },
  {
    file: 'entities-and-tags.html',
    url: 'https://cheese.example/mac',
    expected: {
      title: 'Mac & Cheese for Two \u2013 Easy',
      sourceName: 'Cooks & Co.',
      sourceUrl: 'https://cheese.example/mac',
      author: null,
      servings: 2,
      activeMinutes: 20,
      ingredients: [
        '1 cup macaroni',
        '1/2 cup grated cheddar',
        '1 \u00bd cups milk',
        'a pinch of salt',
      ],
      steps: [
        'Boil the macaroni. Drain it.',
        'Stir in the cheese & milk.',
        'Bake at 350\u00b0F until bubbly.',
      ],
      warnings: [],
    },
  },
  {
    file: 'wrappers-and-junk.html',
    url: 'https://dessert.example/crumble',
    expected: {
      title: 'Peach Crumble',
      sourceName: 'Sample Dessert Site',
      sourceUrl: 'https://dessert.example/crumble',
      author: null,
      servings: 6,
      activeMinutes: 50,
      ingredients: ['4 peaches, sliced', '1/2 cup oats'],
      steps: ['Layer the peaches.', 'Top with oats and bake.'],
      warnings: [],
    },
  },
  {
    file: 'multiple-blocks-one-invalid.html',
    url: 'https://fritters.example/corn',
    expected: {
      title: 'Corn Fritters',
      sourceName: 'fritters.example',
      sourceUrl: 'https://fritters.example/corn',
      author: null,
      servings: 4,
      activeMinutes: null,
      ingredients: ['1 cup corn kernels', '1/2 cup flour', '1 egg'],
      steps: ['Mix.', 'Fry in small spoonfuls.'],
      warnings: [NO_TIMES],
    },
  },
  {
    file: 'several-recipes.html',
    url: 'https://veg.example/roasted',
    expected: {
      title: 'Roasted Carrots',
      sourceName: 'veg.example',
      sourceUrl: 'https://veg.example/roasted',
      author: null,
      servings: 3,
      activeMinutes: null,
      ingredients: ['1 lb carrots', '1 tbsp oil'],
      steps: ['Roast at 220 C for 25 minutes.'],
      warnings: [NO_TIMES],
    },
  },
  {
    file: 'legacy-ingredients.html',
    url: 'https://old.example/pancakes',
    expected: {
      title: 'Old Style Pancakes',
      sourceName: 'old.example',
      sourceUrl: 'https://old.example/pancakes',
      author: null,
      servings: 3,
      activeMinutes: 10,
      ingredients: ['2 cups flour', '2 eggs', '1 1/2 cups milk'],
      steps: ['Whisk it all together.', 'Cook on a griddle.'],
      warnings: [],
    },
  },
  {
    file: 'canonical-url.html',
    url: 'https://rice.example/?utm_source=mail',
    expected: {
      title: 'Herb Rice',
      sourceName: 'rice.example',
      // A relative address is resolved against the page, and the fragment is dropped.
      sourceUrl: 'https://rice.example/rice/herb-rice/',
      author: null,
      servings: null,
      activeMinutes: null,
      ingredients: ['1 cup rice', '1 handful parsley'],
      steps: ['Cook the rice and stir in the parsley.'],
      warnings: [
        'The servings on the page could not be read.',
        'A time on the page could not be read.',
      ],
    },
  },
];

describe('extractRecipeFromHtml with fixture pages', () => {
  it.each(cases)('reads $file', ({ file, url, expected }) => {
    expect(extractRecipeFromHtml(load(file), url)).toEqual(expected);
  });

  it.each([
    'no-structured-data.html',
    'microdata-only.html',
    'non-recipe-type.html',
    'recipe-without-ingredients.html',
    'malformed-json.html',
    'recipe-in-comment.html',
  ])('returns null for %s', (file) => {
    expect(extractRecipeFromHtml(load(file), 'https://example.test/page')).toBeNull();
  });

  it('has a test for every fixture page', () => {
    const tested = new Set([
      ...cases.map((entry) => entry.file),
      'no-structured-data.html',
      'microdata-only.html',
      'non-recipe-type.html',
      'recipe-without-ingredients.html',
      'malformed-json.html',
      'recipe-in-comment.html',
    ]);
    const pages = readdirSync(FIXTURES, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name);
    expect(pages.sort()).toEqual([...tested].sort());
  });
});

describe('extractRecipeFromHtml edge cases', () => {
  const page = (recipe: Record<string, unknown>) =>
    `<script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', ...recipe })}</script>`;
  const base = { name: 'Soup', recipeIngredient: ['1 cup water'] };

  it('needs a title', () => {
    expect(extractRecipeFromHtml(page({ ...base, name: '  ' }), 'https://a.test/')).toBeNull();
    expect(extractRecipeFromHtml(page({ ...base, name: undefined }), 'https://a.test/')).toBeNull();
  });

  it('warns about missing steps and servings', () => {
    const result = extractRecipeFromHtml(page(base), 'https://a.test/');
    expect(result?.steps).toEqual([]);
    expect(result?.warnings).toEqual(['No steps found.', 'No servings found.', NO_TIMES]);
  });

  it('never fills unattended time', () => {
    const result = extractRecipeFromHtml(
      page({ ...base, prepTime: 'PT5M', cookTime: 'PT2H' }),
      'https://a.test/',
    );
    expect(result).not.toHaveProperty('unattendedMinutes');
    expect(result?.activeMinutes).toBe(125);
  });

  it('prefers the page url over the fetched url, and ignores addresses that are not web pages', () => {
    const fetched = 'https://a.test/fetched';
    expect(
      extractRecipeFromHtml(page({ ...base, url: 'https://b.test/x#top' }), fetched)?.sourceUrl,
    ).toBe('https://b.test/x');
    expect(
      extractRecipeFromHtml(page({ ...base, url: 'javascript:alert(1)' }), fetched)?.sourceUrl,
    ).toBe(fetched);
    expect(
      extractRecipeFromHtml(page({ ...base, mainEntityOfPage: 'https://b.test/y' }), fetched)
        ?.sourceUrl,
    ).toBe('https://b.test/y');
    expect(
      extractRecipeFromHtml(
        page({ ...base, mainEntityOfPage: { '@type': 'WebPage', '@id': 'https://b.test/z' } }),
        fetched,
      )?.sourceUrl,
    ).toBe('https://b.test/z');
  });

  it('copes with a page address that is not a valid address', () => {
    const result = extractRecipeFromHtml(page(base), 'not a url');
    expect(result?.sourceUrl).toBeNull();
    expect(result?.sourceName).toBeNull();
  });

  it('uses the first author when there are several', () => {
    const result = extractRecipeFromHtml(
      page({ ...base, author: [{ name: 'First Person' }, { name: 'Second Person' }] }),
      'https://a.test/',
    );
    expect(result?.author).toBe('First Person');
  });

  it('never throws on odd input', () => {
    for (const html of ['', '<', '<script', '\u0000', 'x'.repeat(10_000)]) {
      expect(extractRecipeFromHtml(html, 'https://a.test/')).toBeNull();
    }
  });

  it('reads a large page quickly', () => {
    const filler = '<div class="x">filler &amp; text</div>\n'.repeat(40_000);
    const started = Date.now();
    const result = extractRecipeFromHtml(filler + page(base) + filler, 'https://a.test/');
    expect(result?.title).toBe('Soup');
    expect(Date.now() - started).toBeLessThan(2000);
  });
});
