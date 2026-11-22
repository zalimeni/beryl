import { describe, expect, it } from 'vitest';
import * as fixtures from './fixtures';
import { LIMITS } from '../recipe-import/limits';
import { PAPRIKA_LIMITS } from './limits';
import { paprikaToRecipeDraft } from './map';

function mapped(value: unknown) {
  const result = paprikaToRecipeDraft(value);
  if (result.draft === null) throw new Error(`no draft: ${result.warnings.join(' ')}`);
  return { draft: result.draft, warnings: result.warnings };
}

describe('a full recipe', () => {
  const { draft, warnings } = mapped(fixtures.full);

  it('maps the fields', () => {
    expect(draft).toEqual({
      title: 'Lemon Barley Soup',
      ingredients: [
        '1 cup pearl barley',
        '2 carrots, diced',
        '1 onion, chopped',
        '6 cups vegetable stock',
        '1 lemon, juiced',
      ],
      steps: [
        'Rinse the barley.',
        'Soften the onion and carrots.',
        'Add the barley and stock. Simmer for 40 minutes.',
        'Stir in the lemon juice.',
      ],
      notes: 'A bright soup for cold evenings.\n\nKeeps well for three days.',
      servings: 6,
      activeMinutes: 60,
      sourceName: 'Example Kitchen',
      sourceUrl: 'https://recipes.example/lemon-barley-soup',
      rating: 4,
      tags: ['soup', 'weeknight'],
      courses: [],
    });
  });

  it('has no warnings', () => {
    expect(warnings).toEqual([]);
  });

  it('does not carry the photo or any other ignored field', () => {
    expect(JSON.stringify(draft)).not.toContain('QUJDREVG');
    expect(Object.keys(draft).sort()).toEqual(
      [
        'activeMinutes',
        'courses',
        'ingredients',
        'notes',
        'rating',
        'servings',
        'sourceName',
        'sourceUrl',
        'steps',
        'tags',
        'title',
      ].sort(),
    );
  });
});

describe('missing fields', () => {
  it('a minimal recipe keeps what it has and warns about the rest', () => {
    const { draft, warnings } = mapped(fixtures.minimal);
    expect(draft).toEqual({
      title: 'Toast',
      ingredients: ['2 slices bread', '1 tbsp butter'],
      steps: [],
      notes: null,
      servings: null,
      activeMinutes: null,
      sourceName: null,
      sourceUrl: null,
      rating: null,
      tags: [],
      courses: [],
    });
    expect(warnings).toEqual(['No steps found.', 'No servings found.', 'No time was found.']);
  });

  it('a recipe with only a title is still a draft', () => {
    const { draft, warnings } = mapped(fixtures.titleOnly);
    expect(draft.title).toBe('Mystery Dish');
    expect(draft.ingredients).toEqual([]);
    expect(warnings).toContain('No ingredients found.');
  });

  it('empty strings mean missing, and a rating of 0 means not rated', () => {
    const { draft, warnings } = mapped(fixtures.emptyStrings);
    expect(draft.rating).toBeNull();
    expect(draft.sourceName).toBeNull();
    expect(draft.sourceUrl).toBeNull();
    expect(draft.notes).toBeNull();
    expect(draft.servings).toBeNull();
    expect(draft.steps).toEqual([]);
    expect(warnings).toEqual(['No steps found.', 'No servings found.', 'No time was found.']);
  });
});

describe('times', () => {
  it('adds prep and cook time, and ignores the total', () => {
    expect(mapped(fixtures.full).draft.activeMinutes).toBe(60);
  });

  it('reads the readable time and warns about the other', () => {
    const { draft, warnings } = mapped(fixtures.oddTimes);
    expect(draft.activeMinutes).toBe(80);
    expect(warnings).toContain('A time in the recipe could not be read.');
    expect(draft.servings).toBe(8);
  });

  it('reads ISO times and plain numbers', () => {
    const { draft, warnings } = mapped(fixtures.isoAndNumbers);
    expect(draft.activeMinutes).toBe(15);
    expect(warnings).toEqual([]);
  });

  it('uses the total when it is all there is, and says so', () => {
    const { draft, warnings } = mapped(fixtures.totalOnly);
    expect(draft.activeMinutes).toBe(60);
    expect(draft.servings).toBe(1);
    expect(warnings).toEqual(['Only a total time was found. It is used as active time.']);
  });

  it('warns when no time can be read', () => {
    const { draft, warnings } = mapped(fixtures.nonsenseTimes);
    expect(draft.activeMinutes).toBeNull();
    expect(warnings).toContain('A time in the recipe could not be read.');
    expect(warnings).toContain('No time could be read.');
  });

  it('counts zero as missing', () => {
    const { draft, warnings } = mapped({
      name: 'A',
      prep_time: '0 min',
      cook_time: '0',
      total_time: 'PT0M',
    });
    expect(draft.activeMinutes).toBeNull();
    expect(warnings).toContain('No time could be read.');
  });

  it('refuses times that add up to more than the editor accepts', () => {
    const { draft, warnings } = mapped({ name: 'A', prep_time: '5 days', cook_time: '5 days' });
    expect(draft.activeMinutes).toBeNull();
    expect(warnings).toContain('The times in the recipe are too long.');
  });

  it('never fills in unattended time', () => {
    expect(mapped(fixtures.full).draft).not.toHaveProperty('unattendedMinutes');
  });
});

describe('markup and hidden characters', () => {
  it('strips tags and decodes character references once', () => {
    const { draft } = mapped(fixtures.withHtml);
    expect(draft.title).toBe('Salt & Pepper Noodles');
    expect(draft.ingredients).toEqual(['200 g noodles', '1 tsp salt & pepper']);
    expect(draft.steps).toEqual(['Boil the noodles.', 'Toss with salt.', 'Serve.']);
    expect(draft.notes).toBe('Quick & easy.\n\nTry with extras.alert(1)');
    expect(draft.sourceName).toBe('Example Kitchen');
    expect(draft.sourceUrl).toBe('https://recipes.example/noodles');
  });

  it('removes control, zero-width, and direction-changing characters', () => {
    const { draft } = mapped(fixtures.invisibleCharacters);
    expect(draft.title).toBe('Cake Batter');
    expect(draft.ingredients).toEqual(['1 cup flour', '2 eggs']);
    expect(draft.steps).toEqual(['Mix well.', 'Bake.']);
    expect(draft.servings).toBe(4);
    expect(draft.activeMinutes).toBe(10);
    expect(draft.sourceName).toBe('Example Kitchen');
  });

  it('leaves no tag, control, or hidden character in any text', () => {
    const isUnsafe = (text: string): boolean =>
      [...text].some((char) => {
        const code = char.codePointAt(0) ?? 0;
        return (
          char === '<' ||
          char === '>' ||
          code <= 0x08 ||
          (code >= 0x0e && code <= 0x1f) ||
          (code >= 0x7f && code <= 0x9f) ||
          (code >= 0x200b && code <= 0x200f) ||
          (code >= 0x202a && code <= 0x202e) ||
          code === 0x2060 ||
          (code >= 0x2066 && code <= 0x2069) ||
          code === 0xfeff
        );
      });
    for (const value of Object.values(fixtures.ALL_RECIPE_FIXTURES)) {
      const { draft } = paprikaToRecipeDraft(value);
      if (draft === null) continue;
      const texts = [
        draft.title,
        draft.sourceName ?? '',
        draft.notes ?? '',
        ...draft.ingredients,
        ...draft.steps,
      ];
      for (const text of texts) expect(isUnsafe(text)).toBe(false);
    }
  });
});

describe('ingredient sections and steps', () => {
  it('keeps section header lines as lines', () => {
    const { draft } = mapped(fixtures.withSections);
    expect(draft.ingredients).toEqual([
      'For the sauce:',
      '1 cup stock',
      '1 tbsp flour',
      'Topping:',
      '2 tbsp parsley',
      'Ingredients:',
      '1 pinch salt',
    ]);
  });

  it('removes a leading step number the way the editor does', () => {
    const { draft } = mapped(fixtures.numberedSteps);
    expect(draft.steps).toEqual([
      'Heat the water.',
      'Add the rest.',
      'Simmer.',
      '350 degrees is too hot for this.',
    ]);
  });
});

describe('rating', () => {
  it.each([
    [5, 5],
    [1, 1],
    [0, null],
    ['3', 3],
    ['0', null],
    ['', null],
    [null, null],
  ])('reads %j as %j', (rating, expected) => {
    expect(mapped({ name: 'A', rating }).draft.rating).toBe(expected);
  });

  it.each([9, -1, 2.5, 'four', '4 stars'])('rejects %j and warns', (rating) => {
    const { draft, warnings } = mapped({ name: 'A', rating });
    expect(draft.rating).toBeNull();
    expect(warnings).toContain('The rating could not be read.');
  });
});

describe('source address', () => {
  it('keeps an http or https address and drops the fragment', () => {
    expect(mapped({ name: 'A', source_url: 'http://recipes.example/a#x' }).draft.sourceUrl).toBe(
      'http://recipes.example/a',
    );
  });

  it('drops a user name and password', () => {
    const { draft } = mapped(fixtures.addressWithPassword);
    expect(draft.sourceUrl).toBe('https://recipes.example/soup');
    expect(JSON.stringify(draft)).not.toContain('secret');
  });

  it.each([
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    'ftp://recipes.example/a',
    '/recipes/soup',
    'recipes.example/soup',
    'not an address',
  ])('drops %j and warns', (address) => {
    const { draft, warnings } = mapped({ name: 'A', source_url: address });
    expect(draft.sourceUrl).toBeNull();
    expect(warnings).toContain('The source address is not a web address. It was left out.');
  });

  it('drops an address that grows past the limit when it is written out', () => {
    // Each accented letter is written as six characters in an address.
    const { draft, warnings } = mapped({
      name: 'A',
      source_url: `https://recipes.example/${'\u00e9'.repeat(700)}`,
    });
    expect(draft.sourceUrl).toBeNull();
    expect(warnings).toContain('The source address was too long. It was left out.');
  });
});

describe('limits', () => {
  it('cuts a long title and says so', () => {
    const { draft, warnings } = mapped({ name: 'T'.repeat(500), ingredients: '1 egg' });
    expect(draft.title).toHaveLength(LIMITS.title);
    expect(warnings).toContain(`The title was shortened to ${LIMITS.title} characters.`);
  });

  it('cuts a long source name', () => {
    const { draft, warnings } = mapped({ name: 'A', source: 'S'.repeat(500) });
    expect(draft.sourceName).toHaveLength(LIMITS.sourceName);
    expect(warnings).toContain(`The source name was shortened to ${LIMITS.sourceName} characters.`);
  });

  it('cuts long ingredient lines and steps', () => {
    const { draft, warnings } = mapped({
      name: 'A',
      ingredients: `${'i'.repeat(1000)}\n1 egg`,
      directions: `${'s'.repeat(5000)}\nServe.`,
    });
    expect(draft.ingredients[0]).toHaveLength(LIMITS.ingredientLine);
    expect(draft.steps[0]).toHaveLength(LIMITS.step);
    expect(warnings).toContain(
      `Some ingredient lines were shortened to ${LIMITS.ingredientLine} characters.`,
    );
    expect(warnings).toContain(`Some steps were shortened to ${LIMITS.step} characters.`);
  });

  it('keeps at most 100 ingredient lines and 100 steps', () => {
    const lines = Array.from({ length: 400 }, (_, index) => `${index + 1} g item`).join('\n');
    const { draft, warnings } = mapped({ name: 'A', ingredients: lines, directions: lines });
    expect(draft.ingredients.length).toBeLessThanOrEqual(LIMITS.ingredientLines);
    expect(draft.steps.length).toBeLessThanOrEqual(LIMITS.steps);
    expect(warnings).toContain('Some ingredient lines were left out because there were too many.');
    expect(warnings).toContain('Some steps were left out because there were too many.');
  });

  it('keeps all ingredient lines and steps within the editor text limits', () => {
    const line = 'x'.repeat(290);
    const many = Array.from({ length: 100 }, () => line).join('\n');
    const longSteps = Array.from({ length: 100 }, () => 'y'.repeat(1900)).join('\n');
    const { draft, warnings } = mapped({ name: 'A', ingredients: many, directions: longSteps });
    expect(draft.ingredients.join('\n').length).toBeLessThanOrEqual(
      PAPRIKA_LIMITS.ingredientsChars,
    );
    expect(draft.steps.join('\n').length).toBeLessThanOrEqual(PAPRIKA_LIMITS.stepsChars);
    expect(draft.ingredients.length).toBeGreaterThan(0);
    expect(warnings).toContain('Some steps were left out because there were too many.');
  });

  it('cuts long notes', () => {
    const { draft, warnings } = mapped({ name: 'A', notes: 'n'.repeat(40_000) });
    expect(draft.notes).toHaveLength(PAPRIKA_LIMITS.notes);
    expect(warnings).toContain('The notes were shortened.');
  });

  it('handles huge text without a hang', () => {
    const huge = '<b>'.repeat(40_000);
    const started = Date.now();
    const { draft } = mapped({ name: huge, ingredients: huge, directions: huge, notes: huge });
    expect(draft.title).not.toContain('>');
    expect(Date.now() - started).toBeLessThan(5000);
  });
});

describe('hostile values', () => {
  it('reads the wrong types as missing', () => {
    const { draft, warnings } = mapped(fixtures.wrongTypes);
    expect(draft.title).toBe('Wrong Types');
    expect(draft.ingredients).toEqual([]);
    expect(draft.steps).toEqual([]);
    expect(draft.notes).toBeNull();
    expect(draft.servings).toBeNull();
    expect(draft.sourceName).toBeNull();
    expect(draft.sourceUrl).toBeNull();
    expect(draft.rating).toBeNull();
    expect(warnings).toContain('No ingredients found.');
  });

  it('gives a prototype key no effect', () => {
    const { draft } = mapped(fixtures.prototypeKeys);
    expect(draft.title).toBe('Prototype Soup');
    expect(draft.ingredients).toEqual(['1 cup water']);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('does not take a title from a prototype key', () => {
    expect(paprikaToRecipeDraft(fixtures.prototypeTitleOnly)).toEqual({
      draft: null,
      warnings: ['The recipe has no title.'],
    });
  });

  it('has no draft when the title is missing or is not text', () => {
    for (const value of [
      fixtures.numericTitle,
      { name: '' },
      { name: '   ' },
      { name: '<br>' },
      {},
    ]) {
      expect(paprikaToRecipeDraft(value)).toEqual({
        draft: null,
        warnings: ['The recipe has no title.'],
      });
    }
  });

  it.each(fixtures.notObjects.map((value) => [value]))('has no draft for %j', (value) => {
    expect(paprikaToRecipeDraft(value)).toEqual({
      draft: null,
      warnings: ['The recipe is not readable.'],
    });
  });

  it('never throws on any fixture', () => {
    for (const value of Object.values(fixtures.ALL_RECIPE_FIXTURES)) {
      expect(() => paprikaToRecipeDraft(value)).not.toThrow();
    }
  });

  it('does not change its input', () => {
    const input = structuredClone(fixtures.withHtml);
    paprikaToRecipeDraft(input);
    expect(input).toEqual(fixtures.withHtml);
  });
});

describe('categories as tags', () => {
  const tooLong = 'x'.repeat(41);
  const many = Array.from({ length: 25 }, (_, n) => `Group ${n}`);

  it.each<[string, unknown, string[], RegExp | null]>([
    ['no categories', undefined, [], null],
    ['an empty list', [], [], null],
    ['not a list', 'Soup', [], null],
    ['capitals and spaces', ['  Slow   Cooker ', 'SOUP'], ['slow cooker', 'soup'], null],
    ['repeats after cleaning', ['Soup', 'soup', ' SOUP '], ['soup'], null],
    ['markup and a character reference', ['<b>Soups &amp; Stews</b>'], ['soups & stews'], null],
    ['entries that are not text', ['Soup', 4, null, { a: 1 }], ['soup'], null],
    ['blank entries', ['', '   ', 'Soup'], ['soup'], null],
    ['one too long', ['Soup', tooLong], ['soup'], /^1 category was left out\./],
    ['a comma', ['Soups, Stews', 'Soup'], ['soup'], /^1 category was left out\./],
    ['more than 20', many, many.slice(0, 20).map((tag) => tag.toLowerCase()), /^5 categories/],
  ])('with %s', (_name, categories, tags, warning) => {
    const { draft, warnings } = mapped({ ...fixtures.full, categories });
    expect(draft.tags).toEqual(tags);
    if (warning === null) expect(warnings).toEqual([]);
    else expect(warnings).toEqual([expect.stringMatching(warning)]);
  });
});

describe('courses past the tag limit', () => {
  const plain = Array.from({ length: 21 }, (_, n) => `Group ${n}`);

  it.each<[string, string[], string[], number, RegExp | null]>([
    ['a course after the 20th tag', [...plain, 'Dinner'], ['main'], 20, /^1 category/],
    ['a course first', ['Dinner', ...plain], ['main'], 20, /^1 category/],
    ['21 plain tags', plain, [], 20, /^1 category/],
    ['20 plain tags and a course', [...plain.slice(0, 20), 'Dessert'], ['dessert'], 20, null],
  ])('keeps the course for %s', (_name, categories, courses, tagCount, warning) => {
    const { draft, warnings } = mapped({ ...fixtures.full, categories });
    expect(draft.courses).toEqual(courses);
    expect(draft.tags).toHaveLength(tagCount);
    if (warning === null) expect(warnings).toEqual([]);
    else expect(warnings).toEqual([expect.stringMatching(warning)]);
  });
});

describe('categories as courses', () => {
  it.each<[string, unknown, string[], string[]]>([
    ['Dinner and a cuisine', ['Dinner', 'Italian'], ['main'], ['italian']],
    ['a course only', ['Dessert'], ['dessert'], []],
    ['a synonym, in capitals', ['  MAIN   DISH '], ['main'], []],
    ['two courses, in standard order', ['Pudding', 'Dinner'], ['main', 'dessert'], []],
    ['two words for one course', ['Dinner', 'Supper'], ['main'], []],
    ['a course with a plain tag', ['Soup', 'Side dish'], ['side'], ['soup']],
    ['no course', ['Soup', 'Weeknight'], [], ['soup', 'weeknight']],
  ])('with %s', (_name, categories, courses, tags) => {
    const { draft, warnings } = mapped({ ...fixtures.full, categories });
    expect(draft.courses).toEqual(courses);
    expect(draft.tags).toEqual(tags);
    expect(warnings).toEqual([]);
  });

  it('gives no courses without categories', () => {
    expect(mapped(fixtures.minimal).draft.courses).toEqual([]);
  });
});
