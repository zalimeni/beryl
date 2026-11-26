import { describe, expect, it } from 'vitest';
import {
  emptyValues,
  LIMITS,
  parseRecipeForm,
  readFormValues,
  type RecipeFormValues,
} from './validate';

const valid: RecipeFormValues = {
  ...emptyValues,
  title: 'Test soup',
  ingredients: '1 onion\n2 tbsp oil',
  steps: 'Chop.\nSimmer.',
};

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

const tagNames = (count: number): string[] => Array.from({ length: count }, (_, n) => `t${n}`);
const tagList = (count: number): string => tagNames(count).join(',');

describe('readFormValues', () => {
  it('reads text fields and leaves the rest empty', () => {
    expect(readFormValues(form({ title: 'Soup', status: 'keep' }))).toEqual({
      ...emptyValues,
      title: 'Soup',
      role: '',
      status: 'keep',
    });
  });

  it('makes line endings uniform', () => {
    expect(readFormValues(form({ ingredients: 'a\r\nb\rc' })).ingredients).toBe('a\nb\nc');
  });

  it('treats a file as missing text', () => {
    const data = new FormData();
    data.set('title', new Blob(['x']), 'title.txt');
    expect(readFormValues(data).title).toBe('');
  });
});

describe('parseRecipeForm', () => {
  it('accepts the minimum: a title', () => {
    expect(parseRecipeForm({ ...emptyValues, title: '  Soup  ' })).toEqual({
      ok: true,
      data: {
        title: 'Soup',
        sourceName: null,
        sourceUrl: null,
        servings: null,
        activeMinutes: null,
        unattendedMinutes: null,
        role: 'either',
        status: 'to_try',
        rating: null,
        notes: null,
        ingredients: '',
        steps: '',
        tags: [],
        courses: [],
        buyAs: [],
        excludeFromFixtures: false,
      },
    });
  });

  it('cleans and converts a full form', () => {
    const result = parseRecipeForm({
      ...valid,
      sourceName: ' A book ',
      sourceUrl: ' https://example.com/soup ',
      servings: '4',
      activeMinutes: '15',
      unattendedMinutes: '0',
      role: 'quick',
      status: 'keep',
      rating: '5',
      notes: ' Good on day two. ',
    });
    expect(result).toEqual({
      ok: true,
      data: {
        title: 'Test soup',
        sourceName: 'A book',
        sourceUrl: 'https://example.com/soup',
        servings: 4,
        activeMinutes: 15,
        unattendedMinutes: 0,
        role: 'quick',
        status: 'keep',
        rating: 5,
        notes: 'Good on day two.',
        ingredients: '1 onion\n2 tbsp oil',
        steps: 'Chop.\nSimmer.',
        tags: [],
        courses: [],
        buyAs: [],
        excludeFromFixtures: false,
      },
    });
  });

  it.each([
    ['title', { title: '' }, 'Enter a title.'],
    ['title', { title: '   ' }, 'Enter a title.'],
    [
      'title',
      { title: 'x'.repeat(LIMITS.title + 1) },
      'The title must be 200 characters or fewer.',
    ],
    [
      'sourceUrl',
      { sourceUrl: 'example.com/soup' },
      'Enter a full web address that starts with http:// or https://.',
    ],
    [
      'sourceUrl',
      { sourceUrl: 'javascript:alert(1)' },
      'Enter a full web address that starts with http:// or https://.',
    ],
    [
      'sourceUrl',
      { sourceUrl: 'ftp://example.com/x' },
      'Enter a full web address that starts with http:// or https://.',
    ],
    ['servings', { servings: '0' }, 'Servings must be between 1 and 1000.'],
    ['servings', { servings: '2.5' }, 'Servings must be a whole number.'],
    ['servings', { servings: 'four' }, 'Servings must be a whole number.'],
    ['activeMinutes', { activeMinutes: '-1' }, 'Active minutes must be a whole number.'],
    ['activeMinutes', { activeMinutes: '99999' }, 'Active minutes must be between 0 and 10080.'],
    [
      'unattendedMinutes',
      { unattendedMinutes: '1e3' },
      'Unattended minutes must be a whole number.',
    ],
    ['role', { role: 'sometimes' }, 'Choose prep, quick, or either.'],
    ['role', { role: '' }, 'Choose prep, quick, or either.'],
    ['status', { status: 'gone' }, 'Choose to try, keep, or retired.'],
    ['rating', { rating: '0' }, 'Choose a rating from 1 to 5, or none.'],
    ['rating', { rating: '6' }, 'Choose a rating from 1 to 5, or none.'],
    ['rating', { rating: 'x' }, 'Choose a rating from 1 to 5, or none.'],
    [
      'notes',
      { notes: 'x'.repeat(LIMITS.notes + 1) },
      'The notes must be 10000 characters or fewer.',
    ],
    [
      'ingredients',
      { ingredients: 'x\n'.repeat(LIMITS.ingredientLines + 1) },
      'Use at most 300 ingredient lines.',
    ],
    [
      'steps',
      { steps: 'x'.repeat(LIMITS.stepsText + 1) },
      'The steps must be 20000 characters or fewer.',
    ],
  ])('reports a friendly error for %s: %j', (field, change, message) => {
    const result = parseRecipeForm({ ...valid, ...change });
    expect(result).toEqual({ ok: false, errors: { [field]: message } });
  });

  it('reports every bad field at once', () => {
    const result = parseRecipeForm({ ...valid, title: '', servings: 'x', rating: '9' });
    expect(result).toMatchObject({ ok: false });
    if (!result.ok)
      expect(Object.keys(result.errors).sort()).toEqual(['rating', 'servings', 'title']);
  });

  it('never echoes input in an error', () => {
    const marker = 'secret-marker@@';
    const result = parseRecipeForm({
      ...valid,
      servings: marker,
      sourceUrl: marker,
      rating: marker,
    });
    expect(JSON.stringify(result)).not.toContain(marker);
  });

  it.each([
    ['on', true],
    ['', false],
    ['off', false],
    ['true', false],
  ])('reads the privacy checkbox value %j as %s', (value, expected) => {
    const result = parseRecipeForm({ ...valid, excludeFromFixtures: value });
    expect(result.ok && result.data.excludeFromFixtures).toBe(expected);
  });

  it('reads a missing privacy checkbox from a form as off', () => {
    expect(readFormValues(form({ title: 'Soup' })).excludeFromFixtures).toBe('');
    expect(readFormValues(form({ excludeFromFixtures: 'on' })).excludeFromFixtures).toBe('on');
  });

  it('allows flagged-looking ingredients: no ingredient text is rejected', () => {
    expect(parseRecipeForm({ ...valid, ingredients: '???\n1/0 cup\nor or or' }).ok).toBe(true);
  });

  it.each<[string, string, string[]]>([
    ['nothing', '', []],
    ['one tag', 'soup', ['soup']],
    [
      'tags with commas and spaces',
      ' Soup ,  Slow   Cooker,weeknight ',
      ['soup', 'slow cooker', 'weeknight'],
    ],
    ['repeats', 'soup, Soup, SOUP', ['soup']],
    ['empty parts', ',, soup ,,', ['soup']],
    ['40 characters', 'a'.repeat(40), ['a'.repeat(40)]],
    [
      '20 tags',
      Array.from({ length: 20 }, (_, n) => `t${n}`).join(','),
      Array.from({ length: 20 }, (_, n) => `t${n}`),
    ],
  ])('reads tags from %s', (_name, text, expected) => {
    const result = parseRecipeForm({ ...valid, tags: text });
    expect(result.ok && result.data.tags).toEqual(expected);
  });

  it.each<[string, string, string[], string[]]>([
    ['21 tags with dinner last', `${tagList(20)},dinner`, tagNames(20), ['main']],
    ['21 tags with dinner first', `dinner,${tagList(20)}`, tagNames(20), ['main']],
    [
      '22 tags with two course words',
      `${tagList(20)},supper,pudding`,
      tagNames(20),
      ['main', 'dessert'],
    ],
  ])('saves 20 tags and the courses for %s', (_name, text, expectedTags, expectedCourses) => {
    const result = parseRecipeForm({ ...valid, tags: text });
    expect(result.ok && result.data.tags).toEqual(expectedTags);
    expect(result.ok && result.data.courses).toEqual(expectedCourses);
  });

  it.each<[string, string, boolean]>([
    ['a courses field of 200 characters', 'main,'.repeat(39) + 'main', true],
    ['a courses field of 201 characters', 'x'.repeat(201), false],
  ])('checks the courses length with %s', (_name, courses, ok) => {
    const result = parseRecipeForm({ ...valid, courses });
    expect(result.ok).toBe(ok);
    if (!result.ok) {
      expect(result.errors).toEqual({ courses: 'Choose from the courses listed.' });
    }
  });

  it.each<[string, string, string]>([
    [
      'a tag over 40 characters',
      `soup, ${'a'.repeat(41)}`,
      'Keep each tag to 40 characters or fewer.',
    ],
    ['a control character', 'soup\u0007', 'Keep each tag to 40 characters or fewer.'],
    ['21 tags', Array.from({ length: 21 }, (_, n) => `t${n}`).join(','), 'Use at most 20 tags.'],
    [
      '21 tags with no course among them',
      `${Array.from({ length: 20 }, (_, n) => `t${n}`).join(',')},t20,t21`,
      'Use at most 20 tags.',
    ],
    [
      'a field over 1000 characters',
      'a,'.repeat(501),
      'The tags must be 1000 characters or fewer.',
    ],
  ])('refuses %s', (_name, text, message) => {
    expect(parseRecipeForm({ ...valid, tags: text })).toEqual({
      ok: false,
      errors: { tags: message },
    });
  });
});

describe('courses', () => {
  function formWith(entries: [string, string][]): FormData {
    const data = new FormData();
    for (const [key, value] of entries) data.append(key, value);
    return data;
  }

  it('reads every ticked chip as one comma-separated value', () => {
    const data = formWith([
      ['courses', 'main'],
      ['courses', 'side'],
    ]);
    expect(readFormValues(data).courses).toBe('main,side');
  });

  it('reads no chip as empty', () => {
    expect(readFormValues(formWith([['title', 'Soup']])).courses).toBe('');
  });

  it.each<[string, string, string[]]>([
    ['nothing', '', []],
    ['one course', 'dessert', ['dessert']],
    ['two, put in standard order', 'drink,main', ['main', 'drink']],
    ['a repeat', 'main,main', ['main']],
    ['spaces and capitals', ' Main , SIDE ', ['main', 'side']],
    ['empty parts', ',main,,', ['main']],
  ])('reads courses from %s', (_name, text, expected) => {
    const result = parseRecipeForm({ ...valid, courses: text });
    expect(result.ok && result.data.courses).toEqual(expected);
  });

  it.each<[string, string]>([
    ['a name that is not a course', 'starter'],
    ['one good and one bad', 'main,starter'],
    ['a synonym that is not a course name', 'dinner'],
  ])('refuses %s', (_name, text) => {
    expect(parseRecipeForm({ ...valid, courses: text })).toEqual({
      ok: false,
      errors: { courses: 'Choose from the courses listed.' },
    });
  });

  it.each<[string, string, string, string[], string[]]>([
    ['a tag that is a course', 'Dinner, italian', '', ['main'], ['italian']],
    ['a synonym in capitals', 'DESSERT', '', ['dessert'], []],
    ['a tag and the same chip', 'dinner', 'main', ['main'], []],
    ['a tag and another chip', 'cake', 'main', ['main', 'baking'], []],
    ['no matching tag', 'soup', 'side', ['side'], ['soup']],
    ['a two-word synonym', 'Main  Dish, soup', '', ['main'], ['soup']],
  ])('applies the tag rule: %s', (_name, tags, courses, wantCourses, wantTags) => {
    const result = parseRecipeForm({ ...valid, tags, courses });
    expect(result.ok && [result.data.courses, result.data.tags]).toEqual([wantCourses, wantTags]);
  });
});

describe('buyAs', () => {
  const field = JSON.stringify([
    ['garlic', 1, 'pantry'],
    ['garlic', 2, 'whole'],
  ]);

  it('reads the hidden field from a form', () => {
    expect(readFormValues(form({ buyAs: field })).buyAs).toBe(field);
    expect(readFormValues(form({ title: 'Soup' })).buyAs).toBe('');
  });

  it.each([
    ['blank', '', []],
    [
      'one kind',
      JSON.stringify([['garlic', 1, 'pantry']]),
      [{ text: 'garlic', occurrence: 1, kind: 'pantry' }],
    ],
    [
      'the same line twice keeps the last',
      JSON.stringify([
        ['garlic', 1, 'pantry'],
        ['garlic', 1, 'measured'],
      ]),
      [{ text: 'garlic', occurrence: 1, kind: 'measured' }],
    ],
  ])('accepts %s', (_name, text, expected) => {
    const result = parseRecipeForm({ ...valid, buyAs: text });
    expect(result.ok && result.data.buyAs).toEqual(expected);
  });

  it.each([
    ['not JSON', 'pantry'],
    ['not a list', '{"garlic":"pantry"}'],
    ['an unknown kind', JSON.stringify([['garlic', 1, 'jar']])],
    ['a kind in the wrong case', JSON.stringify([['garlic', 1, 'Pantry']])],
    ['a place of zero', JSON.stringify([['garlic', 0, 'pantry']])],
    ['a place that is text', JSON.stringify([['garlic', '1', 'pantry']])],
    ['an empty line text', JSON.stringify([['', 1, 'pantry']])],
    ['an entry of the wrong length', JSON.stringify([['garlic', 1]])],
  ])('refuses %s without echoing it', (_name, text) => {
    expect(parseRecipeForm({ ...valid, buyAs: text })).toEqual({
      ok: false,
      errors: { buyAs: 'Choose from the kinds listed.' },
    });
  });
});
