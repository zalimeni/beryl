import { describe, expect, it } from 'vitest';
import type { RecipeCourse } from './types';
import {
  escapeLikePattern,
  filtersToQuery,
  hasActiveFilters,
  listPaging,
  MAX_LIMIT,
  MAX_QUERY_LENGTH,
  PAGE_SIZE,
  parseFilters,
  ROLE_FILTER_LABELS,
  rolesFor,
  searchKey,
  searchPatterns,
  statusesFor,
  tagArrayElement,
  tagHref,
  courseHref,
  type RecipeFilters,
  type SearchParamsInput,
  withoutEmptyParams,
} from './filters';

const defaults: RecipeFilters = {
  q: '',
  status: 'active',
  role: null,
  maxActive: null,
  reviewed: null,
  tag: null,
  course: null,
  select: false,
  limit: PAGE_SIZE,
};

describe('parseFilters', () => {
  it('uses defaults for an empty query string', () => {
    expect(parseFilters({})).toEqual(defaults);
  });

  it('reads every filter', () => {
    expect(
      parseFilters({
        q: '  tomato   soup ',
        status: 'retired',
        role: 'quick',
        maxActive: '30',
        reviewed: 'no',
        tag: ' Main  Dish ',
        course: 'side',
        select: '1',
        limit: '60',
      }),
    ).toEqual({
      q: 'tomato soup',
      status: 'retired',
      role: 'quick',
      maxActive: 30,
      reviewed: 'no',
      tag: 'main dish',
      course: 'side',
      select: true,
      limit: 60,
    });
  });

  it('uses the first value when a key repeats', () => {
    expect(parseFilters({ role: ['prep', 'quick'] }).role).toBe('prep');
  });

  it.each([
    [{ status: 'deleted' }, { status: 'active' }],
    [{ status: '' }, { status: 'active' }],
    [{ role: 'sometimes' }, { role: null }],
    [{ maxActive: '-5' }, { maxActive: null }],
    [{ maxActive: 'abc' }, { maxActive: null }],
    [{ maxActive: '1.5' }, { maxActive: null }],
    [{ maxActive: '99999' }, { maxActive: null }],
    [{ maxActive: '0' }, { maxActive: 0 }],
    [{ limit: '5' }, { limit: PAGE_SIZE }],
    [{ limit: '220' }, { limit: 220 }],
    [{ limit: '5000' }, { limit: MAX_LIMIT }],
    [{ limit: '99999999999999999999' }, { limit: MAX_LIMIT }],
    [{ limit: 'abc' }, { limit: PAGE_SIZE }],
    [{ limit: '-40' }, { limit: PAGE_SIZE }],
    [{ limit: '1.5' }, { limit: PAGE_SIZE }],
    [{ limit: String(MAX_LIMIT + 1) }, { limit: MAX_LIMIT }],
    [{ limit: String(MAX_LIMIT) }, { limit: MAX_LIMIT }],
    [{ limit: 'many' }, { limit: PAGE_SIZE }],
    [{ reviewed: 'yes' }, { reviewed: 'yes' }],
    [{ reviewed: 'maybe' }, { reviewed: null }],
    [{ tag: 'Soup' }, { tag: 'soup' }],
    [{ tag: '' }, { tag: null }],
    [{ tag: '   ' }, { tag: null }],
    [{ tag: 'a'.repeat(41) }, { tag: null }],
    [{ tag: 'soup,stew' }, { tag: null }],
    [{ tag: ['stew', 'soup'] }, { tag: 'stew' }],
    [{ course: 'dessert' }, { course: 'dessert' }],
    [{ course: ['main', 'side'] }, { course: 'main' }],
    [{ course: 'Main' }, { course: null }],
    [{ course: 'starter' }, { course: null }],
    [{ course: '' }, { course: null }],
    [{ reviewed: '' }, { reviewed: null }],
    [{ select: 'true' }, { select: false }],
    [{ select: '' }, { select: false }],
  ])('handles %j', (params, expected) => {
    expect(parseFilters(params)).toMatchObject(expected);
  });

  it('cuts a very long search', () => {
    expect(parseFilters({ q: 'a'.repeat(500) }).q).toHaveLength(MAX_QUERY_LENGTH);
  });
});

describe('statusesFor', () => {
  it.each([
    ['active', ['to_try', 'keep']],
    ['to_try', ['to_try']],
    ['keep', ['keep']],
    ['retired', ['retired']],
    ['all', null],
  ] as const)('maps %s', (filter, expected) => {
    expect(statusesFor(filter)).toEqual(expected);
  });
});

describe('rolesFor', () => {
  it.each([
    ['quick', ['quick', 'either']],
    ['prep', ['prep', 'either']],
    ['either', ['either']],
  ] as const)('maps %s', (role, expected) => {
    expect(rolesFor(role)).toEqual(expected);
  });

  it('has a label that names what each choice includes', () => {
    expect(ROLE_FILTER_LABELS.quick).toBe('Quick, or either');
    expect(ROLE_FILTER_LABELS.prep).toBe('Prep, or either');
    expect(ROLE_FILTER_LABELS.either).toBe('Either only');
  });
});

describe('filtersToQuery', () => {
  it('writes nothing for the defaults', () => {
    expect(filtersToQuery(defaults)).toBe('');
  });

  it('writes only what differs', () => {
    expect(
      filtersToQuery({
        q: 'soup & stew',
        status: 'all',
        role: 'prep',
        maxActive: 20,
        reviewed: 'no',
        tag: 'main & side',
        course: 'baking',
        select: true,
        limit: 40,
      }),
    ).toBe(
      '?q=soup+%26+stew&status=all&role=prep&maxActive=20&reviewed=no&tag=main+%26+side&course=baking&select=1&limit=40',
    );
  });

  it('applies overrides', () => {
    expect(filtersToQuery(defaults, { limit: 40 })).toBe('?limit=40');
  });

  it('round-trips through parseFilters', () => {
    const filters: RecipeFilters = {
      q: 'a b',
      status: 'keep',
      role: 'either',
      maxActive: 15,
      reviewed: 'yes',
      tag: 'say "when" & more',
      course: 'drink',
      select: true,
      limit: 80,
    };
    const params = Object.fromEntries(new URLSearchParams(filtersToQuery(filters)));
    expect(parseFilters(params)).toEqual(filters);
  });
});

describe('hasActiveFilters', () => {
  it('ignores the page size', () => {
    expect(hasActiveFilters(defaults)).toBe(false);
    expect(hasActiveFilters({ ...defaults, limit: 60 })).toBe(false);
    expect(hasActiveFilters({ ...defaults, select: true })).toBe(false);
  });

  it.each([
    { q: 'x' },
    { status: 'all' as const },
    { role: 'quick' as const },
    { maxActive: 0 },
    { reviewed: 'no' as const },
    { tag: 'soup' },
    { course: 'main' as const },
  ])('is true for %j', (change) => {
    expect(hasActiveFilters({ ...defaults, ...change })).toBe(true);
  });
});

describe('tagHref', () => {
  it.each([
    ['soup', '/recipes?tag=soup'],
    ['main dish', '/recipes?tag=main+dish'],
    ['a&b=c?#d', '/recipes?tag=a%26b%3Dc%3F%23d'],
  ])('links %j to the list filtered by it', (tag, href) => {
    expect(tagHref(tag)).toBe(href);
    const params = new URLSearchParams(href.split('?')[1]);
    expect(parseFilters(Object.fromEntries(params)).tag).toBe(tag);
  });
});

describe('tagArrayElement', () => {
  it.each([
    ['soup', '"soup"'],
    ['null', '"null"'],
    ['say "when"', '"say \\"when\\""'],
    ['back\\slash', '"back\\\\slash"'],
    ['{braces}', '"{braces}"'],
  ])('quotes %j', (tag, expected) => {
    expect(tagArrayElement(tag)).toBe(expected);
  });
});

describe('escapeLikePattern', () => {
  it.each([
    ['plain', 'plain'],
    ['100%', '100\\%'],
    ['a_b', 'a\\_b'],
    ['back\\slash', 'back\\\\slash'],
    ['%_\\', '\\%\\_\\\\'],
  ])('escapes %j', (text, expected) => {
    expect(escapeLikePattern(text)).toBe(expected);
  });
});

describe('searchPatterns', () => {
  it.each([
    ['empty text', '', []],
    ['only spaces', '   ', []],
    ['one word', 'chicken', ['%chicken%']],
    ['two words', 'chicken rice', ['%chicken%', '%rice%']],
    ['extra spaces and tabs', '  chicken \t  rice  ', ['%chicken%', '%rice%']],
    ['five words', 'a b c d e', ['%a%', '%b%', '%c%', '%d%', '%e%']],
    ['more than five words', 'a b c d e f g', ['%a%', '%b%', '%c%', '%d%', '%e%']],
    ['a percent sign', '100%', ['%100\\%%']],
    ['an underscore', 'a_b', ['%a\\_b%']],
    ['filter syntax', 'a,b (c) d.e', ['%a,b%', '%(c)%', '%d.e%']],
  ])('splits %s', (_name, q, expected) => {
    expect(searchPatterns(q)).toEqual(expected);
  });
});

describe('searchKey', () => {
  it.each([
    ['no filters', {}, ''],
    ['a search', { q: 'soup' }, '?q=soup'],
    [
      'every filter',
      { q: 'soup', status: 'keep', role: 'quick', maxActive: 30 },
      '?q=soup&status=keep&role=quick&maxActive=30',
    ],
  ] as const)('for %s is %j', (_label, overrides, expected) => {
    expect(searchKey({ ...defaults, ...overrides })).toBe(expected);
  });

  it('ignores the page size, so "Load more" is not a new search', () => {
    expect(searchKey({ ...defaults, q: 'soup', limit: PAGE_SIZE * 3 })).toBe(
      searchKey({ ...defaults, q: 'soup' }),
    );
  });

  it('ignores select mode, so entering it keeps the list on screen', () => {
    expect(searchKey({ ...defaults, q: 'soup', select: true })).toBe(
      searchKey({ ...defaults, q: 'soup' }),
    );
  });

  it('changes when any filter changes', () => {
    const base = searchKey(defaults);
    for (const change of [
      { q: 'a' },
      { status: 'all' },
      { role: 'prep' },
      { maxActive: 0 },
      { reviewed: 'no' },
      { tag: 'soup' },
    ] as const) {
      expect(searchKey({ ...defaults, ...change })).not.toBe(base);
    }
  });
});

describe('listPaging', () => {
  it.each([
    [PAGE_SIZE, true, { kind: 'more', limit: PAGE_SIZE * 2 }],
    [200, true, { kind: 'more', limit: 220 }],
    [MAX_LIMIT - PAGE_SIZE, true, { kind: 'more', limit: MAX_LIMIT }],
    [MAX_LIMIT - 5, true, { kind: 'more', limit: MAX_LIMIT }],
    [MAX_LIMIT, true, { kind: 'cap' }],
    [PAGE_SIZE, false, { kind: 'end' }],
    [MAX_LIMIT, false, { kind: 'end' }],
  ])('at limit %i with more %s gives %j', (limit, hasMore, expected) => {
    expect(listPaging({ ...defaults, limit }, hasMore)).toEqual(expected);
  });

  it.each([[201], [250], [450]])(
    'with %i recipes, every "Load more" link parses to a larger page until all show',
    (total) => {
      let filters = parseFilters({});
      const shown = [filters.limit];
      for (;;) {
        const paging = listPaging(filters, total > filters.limit);
        if (paging.kind !== 'more') break;
        const query = new URLSearchParams(filtersToQuery(filters, { limit: paging.limit }));
        filters = parseFilters(Object.fromEntries(query));
        shown.push(filters.limit);
      }
      expect(shown.every((limit, n) => n === 0 || limit > shown[n - 1]!)).toBe(true);
      expect(filters.limit).toBeGreaterThanOrEqual(total);
    },
  );
});

describe('withoutEmptyParams', () => {
  it.each<[string, SearchParamsInput, string | null]>([
    ['nothing at all', {}, null],
    ['only filled values', { q: 'leek', status: 'active' }, null],
    ['an undefined value', { q: undefined }, null],
    [
      'empty fields beside a value',
      { q: '', status: 'active', role: '', maxActive: '' },
      '?status=active',
    ],
    ['only empty fields', { q: '', role: '' }, ''],
    ['a repeated name with an empty copy', { tag: ['soup', ''] }, '?tag=soup'],
    ['a value needing escape', { q: 'a&b', role: '' }, '?q=a%26b'],
  ])('with %s gives %j', (_name, params, expected) => {
    expect(withoutEmptyParams(params)).toBe(expected);
  });
});

describe('courseHref', () => {
  it.each<[RecipeCourse, string]>([
    ['main', '/recipes?course=main'],
    ['dessert', '/recipes?course=dessert'],
  ])('for %s is %s', (course, href) => {
    expect(courseHref(course)).toBe(href);
  });
});
