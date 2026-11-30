import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecipeCourse, RecipeRole, RecipeStatus } from './types';
import {
  filtersToQuery,
  listPaging,
  MAX_LIMIT,
  PAGE_SIZE,
  parseFilters,
  type SearchParamsInput,
} from './filters';

vi.mock('server-only', () => ({}));

interface FakeRow {
  id: string;
  title: string;
  status: RecipeStatus;
  role: RecipeRole;
  active_minutes: number | null;
  unattended_minutes: number | null;
  needs_review: boolean;
  unmatched_only: boolean;
  missing_ingredients: boolean;
  missing_steps: boolean;
  reviewed_at: string | null;
  updated_at: string;
  search_text: string;
  tags: string[];
  courses: RecipeCourse[];
  created_at: string;
  source_kind: string | null;
}

// The server's row cap per request, as on PostgREST by default.
const SERVER_MAX_ROWS = 1000;

let table: FakeRow[] = [];
let requests: { from: number; to: number }[] = [];
/** The `ilike` patterns on `search_text` of each request, in order. */
let searches: string[][] = [];
/** The `contains` values on `tags` of each request, as sent. */
let tagFilters: string[][][] = [];
/** The `contains` values on `courses` of each request, as sent. */
let courseFilters: string[][][] = [];

/**
 * Read one array literal element as Postgres does: a quoted element with
 * `\` escapes, or a bare one. A bare `null` is SQL null.
 */
function readElement(element: string): string | null {
  const quoted = /^"((?:[^"\\]|\\.)*)"$/.exec(element);
  if (quoted) return quoted[1]!.replace(/\\(.)/g, '$1');
  return element.toLowerCase() === 'null' ? null : element.trim();
}

/** An `ilike` pattern as a regular expression. `\` escapes `%` and `_`. */
function likeToRegExp(pattern: string): RegExp {
  let source = '';
  for (let n = 0; n < pattern.length; n += 1) {
    const char = pattern[n]!;
    if (char === '\\') source += pattern[++n]!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    else if (char === '%') source += '.*';
    else if (char === '_') source += '.';
    else source += char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${source}$`, 'is');
}

type Order = { column: keyof FakeRow; ascending: boolean };

/** A stand-in for the parts of the query builder that `listRecipes` uses. */
class FakeQuery {
  private readonly tests: ((row: FakeRow) => boolean)[] = [];
  private readonly orders: Order[] = [];
  private readonly searchPatterns: string[] = [];
  private readonly tagValues: string[][] = [];
  private readonly courseValues: string[][] = [];
  private window: { from: number; to: number } | null = null;

  select() {
    return this;
  }
  in(column: keyof FakeRow, values: unknown[]) {
    this.tests.push((row) => values.includes(row[column]));
    return this;
  }
  lt(column: keyof FakeRow, value: number) {
    this.tests.push((row) => row[column] !== null && (row[column] as number) < value);
    return this;
  }
  eq(column: keyof FakeRow, value: unknown) {
    this.tests.push((row) => row[column] === value);
    return this;
  }
  is(column: keyof FakeRow, value: null) {
    this.tests.push((row) => row[column] === value);
    return this;
  }
  not(column: keyof FakeRow, operator: 'is', value: null) {
    this.tests.push((row) => row[column] !== value);
    return this;
  }
  /** Only the `a.eq.false,b.eq.false` form that the list sends: a row passes when any term holds. */
  or(expression: string) {
    const terms = expression.split(',').map((term) => {
      const [column, op, value] = term.split('.');
      expect(op).toBe('eq');
      return [column as keyof FakeRow, value === 'true'] as const;
    });
    this.tests.push((row) => terms.some(([column, value]) => row[column] === value));
    return this;
  }
  ilike(column: keyof FakeRow, pattern: string) {
    if (column === 'search_text') this.searchPatterns.push(pattern);
    const regExp = likeToRegExp(pattern);
    this.tests.push((row) => regExp.test(String(row[column])));
    return this;
  }
  contains(column: keyof FakeRow, values: string[]) {
    if (column === 'tags') this.tagValues.push(values);
    if (column === 'courses') this.courseValues.push(values);
    // The builder joins the values with commas inside braces.
    const wanted = values.join(',').split(',').map(readElement);
    this.tests.push((row) =>
      wanted.every((tag) => tag !== null && (row[column] as string[]).includes(tag)),
    );
    return this;
  }
  order(column: keyof FakeRow, options: { ascending?: boolean } = {}) {
    this.orders.push({ column, ascending: options.ascending ?? true });
    return this;
  }
  range(from: number, to: number) {
    this.window = { from, to };
    return this;
  }
  overrideTypes() {
    return this;
  }
  then<T>(resolve: (value: { data: FakeRow[]; error: null }) => T) {
    const { from, to } = this.window ?? { from: 0, to: SERVER_MAX_ROWS - 1 };
    requests.push({ from, to });
    searches.push(this.searchPatterns);
    tagFilters.push(this.tagValues);
    courseFilters.push(this.courseValues);
    const rows = table
      .filter((row) => this.tests.every((test) => test(row)))
      .sort((a, b) => compareBy(this.orders, a, b))
      .slice(from, Math.min(to + 1, from + SERVER_MAX_ROWS));
    return Promise.resolve({ data: rows, error: null }).then(resolve);
  }
}

function compareBy(orders: Order[], a: FakeRow, b: FakeRow): number {
  for (const { column, ascending } of orders) {
    const left = String(a[column]);
    const right = String(b[column]);
    if (left !== right) return (left < right ? -1 : 1) * (ascending ? 1 : -1);
  }
  return 0;
}

vi.mock('./db', () => ({
  createRecipesClient: () => Promise.resolve({ from: () => new FakeQuery() }),
}));

const { listRecipes } = await import('./queries');

const STATUSES: RecipeStatus[] = ['to_try', 'keep', 'retired'];
const ROLES: RecipeRole[] = ['quick', 'prep', 'either'];
const WORDS = ['Soup', 'Stew', 'Bake', 'Salad', 'Curry'];
const MAINS = ['chicken', 'beef', 'tofu'];
const SIDES = ['rice', 'noodles'];
const SOURCES = ['instagram', 'paprika', 'link', 'shared', null];

/**
 * Made-up recipes. Many share an `updated_at`, as after an import, so the
 * order rests on the id as well.
 */
function makeRecipes(count: number): FakeRow[] {
  return Array.from({ length: count }, (_, n) => ({
    id: `00000000-0000-4000-8000-${String((n * 7919) % 1_000_000_007).padStart(12, '0')}`,
    title: `${WORDS[n % WORDS.length]} ${n}`,
    // As the view builds it: title, then the ingredient lines, lowercase.
    search_text:
      `${WORDS[n % WORDS.length]} ${n} 1 lb ${MAINS[Math.floor(n / 2) % MAINS.length]} 2 cups ${SIDES[Math.floor(n / 7) % SIDES.length]}`.toLowerCase(),
    status: STATUSES[n % STATUSES.length]!,
    role: ROLES[Math.floor(n / 3) % ROLES.length]!,
    active_minutes: n % 4 === 0 ? null : (n % 90) + 5,
    unattended_minutes: null,
    needs_review: n % 5 === 0,
    unmatched_only: false,
    missing_ingredients: false,
    missing_steps: false,
    reviewed_at: n % 2 === 0 ? null : '2026-11-01T00:00:00Z',
    updated_at: `2026-11-${String(1 + (n % 9)).padStart(2, '0')}T00:00:00Z`,
    tags: [
      ...(n % 3 === 0 ? ['soup'] : []),
      ...(n % 4 === 0 ? ['null'] : []),
      ...(n % 6 === 0 ? ['say "when"'] : []),
    ],
    // Many share a day, as after an import, so the order rests on the id as well.
    created_at: `2026-10-${String(1 + (n % 20)).padStart(2, '0')}T00:00:00Z`,
    source_kind: SOURCES[n % SOURCES.length]!,
    courses: [
      ...(n % 2 === 0 ? (['main'] as const) : []),
      ...(n % 5 === 0 ? (['side'] as const) : []),
      ...(n % 11 === 0 ? (['dessert'] as const) : []),
    ],
  }));
}

/** Page through the list by following "Load more", as a person would. */
async function pageThrough(params: SearchParamsInput) {
  let filters = parseFilters(params);
  const pages: string[][] = [];
  for (;;) {
    const { items, hasMore } = await listRecipes(filters);
    pages.push(items.map((item) => item.id));
    const paging = listPaging(filters, hasMore);
    if (paging.kind !== 'more') return { pages, last: paging.kind };
    const next = new URLSearchParams(filtersToQuery(filters, { limit: paging.limit }));
    filters = parseFilters(Object.fromEntries(next));
  }
}

beforeEach(() => {
  requests = [];
  searches = [];
  tagFilters = [];
  courseFilters = [];
});

describe('listRecipes hides recipes with no ingredients and no method', () => {
  it.each([
    ['has both', false, false, true],
    ['no ingredients', true, false, true],
    ['no method', false, true, true],
    ['neither', true, true, false],
  ])('a recipe with %s', async (_label, noIngredients, noSteps, shown) => {
    table = makeRecipes(1);
    table[0]!.missing_ingredients = noIngredients;
    table[0]!.missing_steps = noSteps;
    const { items } = await listRecipes(parseFilters({ status: 'all' }));
    expect(items.map((item) => item.id)).toEqual(shown ? [table[0]!.id] : []);
  });

  it('hides it from a search that matches it', async () => {
    table = makeRecipes(2);
    table[0]!.missing_ingredients = true;
    table[0]!.missing_steps = true;
    const { items } = await listRecipes(parseFilters({ q: 'soup', status: 'all' }));
    expect(items.map((item) => item.title)).not.toContain(table[0]!.title);
  });
});

describe('listRecipes time, source, and sort', () => {
  const ids = (items: { id: string }[]) => items.map((item) => item.id);

  it.each([
    ['30', 30],
    ['60', 60],
  ])(
    'time %s keeps recipes under %i active minutes and drops those with none',
    async (time, max) => {
      table = makeRecipes(200);
      const { items } = await listRecipes({ ...parseFilters({ status: 'all', time }), limit: 200 });
      const expected = table.filter(
        (row) => row.active_minutes !== null && row.active_minutes < max,
      );
      expect(items.length).toBe(expected.length);
      expect(items.every((item) => item.active_minutes !== null && item.active_minutes < max)).toBe(
        true,
      );
    },
  );

  it.each([
    ['instagram', 'instagram'],
    ['paprika', 'paprika'],
    ['link', 'link'],
    ['shared', 'shared'],
    ['hand', null],
  ])('source %s keeps recipes with source_kind %s', async (source, kind) => {
    table = makeRecipes(100);
    const { items } = await listRecipes({ ...parseFilters({ status: 'all', source }), limit: 100 });
    expect(ids(items).sort()).toEqual(
      table
        .filter((row) => row.source_kind === kind)
        .map((row) => row.id)
        .sort(),
    );
  });

  it.each([
    ['newest', (a: FakeRow, b: FakeRow) => (a.created_at < b.created_at ? 1 : -1)],
    ['oldest', (a: FakeRow, b: FakeRow) => (a.created_at < b.created_at ? -1 : 1)],
  ])('sort %s orders by created_at and ends ties by id', async (sort, compare) => {
    table = makeRecipes(60);
    const { items } = await listRecipes({ ...parseFilters({ status: 'all', sort }), limit: 60 });
    const dates = items.map((item) => table.find((row) => row.id === item.id)!.created_at);
    const sorted = [...dates].sort((a, b) =>
      compare({ created_at: a } as FakeRow, { created_at: b } as FakeRow),
    );
    expect(dates).toEqual(sorted);
    for (let n = 1; n < dates.length; n += 1) {
      if (dates[n] === dates[n - 1]) expect(items[n]!.id > items[n - 1]!.id).toBe(true);
    }
  });

  it.each([
    ['all', ['keep', 'retired', 'to_try']],
    ['keep', ['keep']],
    ['to_try', ['to_try']],
    ['retired', ['keep', 'retired', 'to_try']],
  ])('status %s lists %j', async (status, shown) => {
    table = makeRecipes(60);
    const { items } = await listRecipes({ ...parseFilters({ status }), limit: 60 });
    const found = new Set(items.map((item) => table.find((r) => r.id === item.id)!.status));
    expect([...found].sort()).toEqual([...shown].sort());
  });

  it('works together with search text, status, and course', async () => {
    table = makeRecipes(300);
    const { items } = await listRecipes({
      ...parseFilters({
        q: 'rice',
        status: 'all',
        course: 'main',
        time: '60',
        source: 'paprika',
        sort: 'newest',
      }),
      limit: 300,
    });
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      const row = table.find((r) => r.id === item.id)!;
      expect(row.search_text).toContain('rice');
      expect(row.courses).toContain('main');
      expect(row.source_kind).toBe('paprika');
      expect(row.active_minutes).toBeLessThan(60);
    }
  });
});

describe('listRecipes paging', () => {
  it.each([
    ['no filters', 450, {}],
    ['all statuses', 450, { status: 'all' }],
    ['a search', 450, { q: 'soup', status: 'all' }],
    ['active time and source', 900, { time: '60', source: 'link', status: 'all' }],
    ['newest added first', 450, { sort: 'newest', status: 'all' }],
    ['oldest added first', 450, { sort: 'oldest', status: 'all' }],
    ['not reviewed', 450, { reviewed: 'no', status: 'all' }],
    ['search and every filter', 450, { q: 'a', status: 'all', time: '60', reviewed: 'yes' }],
    ['250 recipes', 250, { status: 'all' }],
    ['an ingredient search', 450, { q: 'chicken rice', status: 'all' }],
    ['an ingredient search past 200', 1500, { q: 'chicken rice', status: 'all' }],
    [
      'an ingredient search and every filter',
      3000,
      { q: 'Chicken RICE', status: 'all', time: '60', reviewed: 'yes' },
    ],
    ['a tag', 450, { tag: 'soup', status: 'all' }],
    ['a tag and a search', 1500, { tag: 'Soup', q: 'chicken', status: 'all' }],
    [
      'a tag, a search, and every filter',
      8000,
      { tag: 'soup', q: 'rice', status: 'all', time: '60', reviewed: 'yes' },
    ],
  ])('with %s over %i recipes, reaches every match once in order', async (_, count, params) => {
    table = makeRecipes(count);
    const filters = parseFilters(params);
    const expected = (await listRecipes({ ...filters, limit: MAX_LIMIT })).items.map(
      (item) => item.id,
    );
    expect(expected.length).toBeGreaterThan(2 * PAGE_SIZE);
    expect(expected.length).toBeLessThan(MAX_LIMIT);

    const { pages, last } = await pageThrough(params);

    expect(last).toBe('end');
    const final = pages.at(-1)!;
    expect(final).toEqual(expected);
    expect(new Set(final).size).toBe(final.length);
    pages.forEach((page, n) => {
      expect(page).toEqual(final.slice(0, page.length));
      if (n > 0) expect(page.length).toBeGreaterThan(pages[n - 1]!.length);
    });
  });

  it('with 250 recipes, eleven "Load more" taps show 240 rows', async () => {
    table = makeRecipes(250);
    const { pages } = await pageThrough({ status: 'all' });
    expect(pages[11]).toHaveLength(240);
    expect(pages.map((page) => page.length)).toEqual([
      20, 40, 60, 80, 100, 120, 140, 160, 180, 200, 220, 240, 250,
    ]);
  });

  it('matches the full sort order: title, then id', async () => {
    table = makeRecipes(450);
    const { items } = await listRecipes(parseFilters({ status: 'all', limit: '450' }));
    const sorted = [...table].sort(
      (a, b) =>
        (a.title < b.title ? -1 : a.title > b.title ? 1 : 0) ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
    expect(items.map((item) => item.id)).toEqual(sorted.map((row) => row.id));
  });

  it.each([
    [1100, true, 'cap'],
    [MAX_LIMIT, false, 'end'],
  ])('with %i recipes at the cap, has more %s and ends with %s', async (count, hasMore, last) => {
    table = makeRecipes(count);
    const filters = parseFilters({ status: 'all', limit: String(MAX_LIMIT) });
    const list = await listRecipes(filters);
    expect(list.items).toHaveLength(MAX_LIMIT);
    expect(list.hasMore).toBe(hasMore);
    expect(listPaging(filters, list.hasMore).kind).toBe(last);
    expect(requests).toEqual([
      { from: 0, to: SERVER_MAX_ROWS - 1 },
      { from: SERVER_MAX_ROWS, to: MAX_LIMIT },
    ]);
  });

  it('asks for one extra row in a single request below the cap', async () => {
    table = makeRecipes(450);
    await listRecipes(parseFilters({ limit: '220' }));
    expect(requests).toEqual([{ from: 0, to: 220 }]);
  });

  it('applies the search to every request at the cap', async () => {
    table = makeRecipes(8000);
    const filters = parseFilters({ q: 'chicken rice', status: 'all', limit: String(MAX_LIMIT) });
    const list = await listRecipes(filters);
    expect(list.items).toHaveLength(MAX_LIMIT);
    expect(list.hasMore).toBe(true);
    expect(requests).toHaveLength(2);
    expect(searches).toEqual([
      ['%chicken%', '%rice%'],
      ['%chicken%', '%rice%'],
    ]);
  });
});

describe('listRecipes search', () => {
  beforeEach(() => {
    table = makeRecipes(60);
  });

  it('finds a recipe by ingredient words that are not in its title', async () => {
    const { items } = await listRecipes(parseFilters({ q: 'chicken rice', status: 'all' }));
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      expect(item.title.toLowerCase()).not.toMatch(/chicken|rice/);
      const row = table.find((recipe) => recipe.id === item.id)!;
      expect(row.search_text).toMatch(/chicken.*rice/);
    }
  });

  it.each([
    ['every word must match', 'chicken noodles', (text: string) => /chicken.*noodles/.test(text)],
    ['a title word', 'soup', (text: string) => text.startsWith('soup ')],
    ['a word that matches nothing', 'lamb', () => false],
    [
      'words past the fifth are ignored',
      'chicken 1 lb 2 cups lamb',
      (text: string) => text.includes('chicken'),
    ],
  ])('%s', async (_name, q, matches) => {
    const { items } = await listRecipes(parseFilters({ q, status: 'all' }));
    const expected = table.filter((row) => matches(row.search_text)).map((row) => row.id);
    expect(new Set(items.map((item) => item.id))).toEqual(new Set(expected));
    expect(searches[0]).toHaveLength(Math.min(q.split(' ').length, 5));
  });

  it('sends no search filter for an empty search', async () => {
    await listRecipes(parseFilters({ q: '   ', status: 'all' }));
    expect(searches).toEqual([[]]);
  });
});

describe('listRecipes tag filter', () => {
  beforeEach(() => {
    table = makeRecipes(120);
  });

  it.each<[string, string, string]>([
    ['a plain tag', 'soup', 'soup'],
    ['a tag in capitals', 'SOUP', 'soup'],
    ['the word null', 'null', 'null'],
    ['a tag with quotes', 'say "when"', 'say "when"'],
  ])('finds recipes with %s', async (_name, raw, tag) => {
    const { items } = await listRecipes(parseFilters({ tag: raw, status: 'all', limit: '200' }));
    const expected = table.filter((row) => row.tags.includes(tag)).map((row) => row.id);
    expect(expected.length).toBeGreaterThan(0);
    expect(new Set(items.map((item) => item.id))).toEqual(new Set(expected));
  });

  it('sends the tag quoted, so it is read as text', async () => {
    await listRecipes(parseFilters({ tag: 'say "when"' }));
    expect(tagFilters).toEqual([[['"say \\"when\\""']]]);
  });

  it.each<[string, Record<string, string>]>([
    ['no tag', {}],
    ['a tag that cannot be a tag', { tag: 'a'.repeat(41) }],
    ['a blank tag', { tag: '   ' }],
  ])('sends no tag filter for %s', async (_name, params) => {
    await listRecipes(parseFilters(params));
    expect(tagFilters).toEqual([[]]);
  });

  it('applies the tag and the search to every request at the cap', async () => {
    table = makeRecipes(12_000);
    const filters = parseFilters({
      tag: 'soup',
      q: 'rice',
      status: 'all',
      limit: String(MAX_LIMIT),
    });
    const list = await listRecipes(filters);
    expect(list.items).toHaveLength(MAX_LIMIT);
    expect(list.hasMore).toBe(true);
    expect(requests).toHaveLength(2);
    expect(tagFilters).toEqual([[['"soup"']], [['"soup"']]]);
    expect(searches).toEqual([['%rice%'], ['%rice%']]);
    for (const item of list.items) {
      expect(table.find((row) => row.id === item.id)!.tags).toContain('soup');
    }
  });
});

describe('listRecipes course filter', () => {
  beforeEach(() => {
    table = makeRecipes(120);
  });

  it.each<RecipeCourse>(['main', 'side', 'dessert'])(
    'finds recipes with the %s course',
    async (course) => {
      const { items } = await listRecipes(parseFilters({ course, status: 'all', limit: '200' }));
      const expected = table.filter((row) => row.courses.includes(course)).map((row) => row.id);
      expect(expected.length).toBeGreaterThan(0);
      expect(new Set(items.map((item) => item.id))).toEqual(new Set(expected));
      expect(courseFilters).toEqual([[[course]]]);
    },
  );

  it.each<[string, Record<string, string>]>([
    ['no course', {}],
    ['a name that is not a course', { course: 'starter' }],
    ['a course in capitals', { course: 'Main' }],
  ])('sends no course filter for %s', async (_name, params) => {
    await listRecipes(parseFilters(params));
    expect(courseFilters).toEqual([[]]);
  });

  it('combines with the tag and the search', async () => {
    const { items } = await listRecipes(
      parseFilters({ course: 'main', tag: 'soup', q: 'rice', status: 'all', limit: '200' }),
    );
    for (const item of items) {
      const row = table.find((candidate) => candidate.id === item.id)!;
      expect(row.courses).toContain('main');
      expect(row.tags).toContain('soup');
    }
    expect(courseFilters).toEqual([[['main']]]);
    expect(tagFilters).toEqual([[['"soup"']]]);
  });
});
