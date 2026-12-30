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
  SORT_LABELS,
  SOURCE_FILTER_LABELS,
  TIME_FILTER_LABELS,
  timeLimit,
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
  status: 'all',
  time: null,
  source: null,
  sort: 'title',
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
        status: 'keep',
        time: '30',
        source: 'instagram',
        sort: 'newest',
        reviewed: 'no',
        tag: ' Main  Dish ',
        course: 'side',
        select: '1',
        limit: '60',
      }),
    ).toEqual({
      q: 'tomato soup',
      status: 'keep',
      time: '30',
      source: 'instagram',
      sort: 'newest',
      reviewed: 'no',
      tag: 'main dish',
      course: 'side',
      select: true,
      limit: 60,
    });
  });

  it('uses the first value when a key repeats', () => {
    expect(parseFilters({ time: ['60', '30'] }).time).toBe('60');
  });

  it('ignores the old role and maxActive parameters', () => {
    expect(parseFilters({ role: 'quick', maxActive: '30' })).toEqual(defaults);
  });

  it.each([
    [{ status: 'deleted' }, { status: 'all' }],
    [{ status: '' }, { status: 'all' }],
    [{ status: 'active' }, { status: 'all' }],
    [{ status: 'retired' }, { status: 'all' }],
    [{ status: 'keep' }, { status: 'keep' }],
    [{ status: 'to_try' }, { status: 'to_try' }],
    [{ time: '45' }, { time: null }],
    [{ time: 'abc' }, { time: null }],
    [{ time: '30' }, { time: '30' }],
    [{ time: '60' }, { time: '60' }],
    [{ source: 'email' }, { source: null }],
    [{ source: 'hand' }, { source: 'hand' }],
    [{ source: 'shared' }, { source: 'shared' }],
    [{ sort: 'random' }, { sort: 'title' }],
    [{ sort: 'title' }, { sort: 'title' }],
    [{ sort: 'oldest' }, { sort: 'oldest' }],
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
    ['all', null],
    ['to_try', ['to_try']],
    ['keep', ['keep']],
  ] as const)('maps %s', (filter, expected) => {
    expect(statusesFor(filter)).toEqual(expected);
  });
});

describe('time, source, and sort choices', () => {
  it.each([
    ['30', 30],
    ['60', 60],
  ] as const)('time %s is a limit of %i minutes', (time, limit) => {
    expect(timeLimit(time)).toBe(limit);
  });

  it('has plain labels', () => {
    expect(TIME_FILTER_LABELS).toEqual({ '30': 'Under 30 min', '60': 'Under 1 h' });
    expect(SOURCE_FILTER_LABELS).toEqual({
      instagram: 'Instagram',
      paprika: 'Paprika',
      link: 'Web link',
      shared: 'Shared from phone',
      hand: 'Added by hand',
    });
    expect(SORT_LABELS).toEqual({
      title: 'Title',
      newest: 'Newest added',
      oldest: 'Oldest added',
    });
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
        status: 'to_try',
        time: '60',
        source: 'hand',
        sort: 'oldest',
        reviewed: 'no',
        tag: 'main & side',
        course: 'baking',
        select: true,
        limit: 40,
      }),
    ).toBe(
      '?q=soup+%26+stew&status=to_try&time=60&source=hand&sort=oldest&reviewed=no&tag=main+%26+side&course=baking&select=1&limit=40',
    );
  });

  it('applies overrides', () => {
    expect(filtersToQuery(defaults, { limit: 40 })).toBe('?limit=40');
  });

  it('round-trips through parseFilters', () => {
    const filters: RecipeFilters = {
      q: 'a b',
      status: 'keep',
      time: '30',
      source: 'paprika',
      sort: 'newest',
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
    { status: 'keep' as const },
    { time: '30' as const },
    { source: 'link' as const },
    { sort: 'newest' as const },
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
      { q: 'soup', status: 'keep', time: '30', source: 'shared', sort: 'oldest' },
      '?q=soup&status=keep&time=30&source=shared&sort=oldest',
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
      { status: 'keep' },
      { time: '60' },
      { source: 'hand' },
      { sort: 'newest' },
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
