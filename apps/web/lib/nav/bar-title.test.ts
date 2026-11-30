import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MEMBER_ROLES, type MemberRole } from '../auth/access';
import { BAR_TITLES, barTitleFor, resolveBarTitle } from './bar-title';
import { pathSegments, type RecipeExists } from './route-match';

const ID = '3f2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6b';

/** `H:` is a title that is the page's `h1`. `T:` is plain text, with the `h1` in the page. */
type Expected = `H:${string}` | `T:${string}` | null;

/**
 * Every page of the signed-in app, and what its bar title is. A new page must
 * be added here, so each page gets a decision. The old addresses that only
 * redirect have no title.
 */
const PAGES: readonly (readonly [route: string, expected: Expected])[] = [
  ['/', null],
  ['/attention', null],
  ['/groceries', 'H:Groceries'],
  ['/groceries/review', 'H:Review groceries'],
  ['/groceries/pantry', 'H:Pantry'],
  ['/import', 'H:Import'],
  ['/import/log', 'H:Import log'],
  ['/plan', 'H:Plan'],
  ['/plan/add', 'H:Add a meal'],
  ['/recipes', 'H:Recipes'],
  [`/recipes/${ID}`, 'T:Recipe'],
  [`/recipes/${ID}/edit`, 'H:Edit recipe'],
  ['/recipes/import', null],
  ['/recipes/new', 'H:Add recipe'],
  ['/recipes/to-fix', 'H:Recipes'],
  ['/settings', 'H:Settings'],
  ['/settings/account', 'H:Account'],
  ['/settings/about', 'H:About Beryl'],
  ['/settings/appearance', 'H:Appearance'],
  ['/settings/household', 'H:Household'],
  ['/settings/members', 'H:Members'],
  ['/settings/devices', 'H:Devices'],
  ['/settings/feedback', 'H:Feedback'],
  ['/settings/connector', 'H:Connect Claude'],
  ['/settings/ingredients', 'H:Ingredients'],
  ['/settings/preferences', 'H:Preferences'],
];

function describeTitle(route: string): Expected {
  const title = barTitleFor(pathSegments(route));
  if (title === null) return null;
  return `${title.heading ? 'H' : 'T'}:${title.text}`;
}

describe('barTitleFor', () => {
  it.each(PAGES)('%s has the bar title %j', (route, expected) => {
    expect(describeTitle(route)).toBe(expected);
  });

  const ROLES: readonly (MemberRole | undefined)[] = [...MEMBER_ROLES, undefined];

  it.each(
    PAGES.flatMap(([route, expected]) => ROLES.map((role) => [route, role, expected] as const)),
  )('%s for role %s shows the same title', async (route, role, expected) => {
    // The title does not depend on who looks. Only a recipe's heading can
    // change, and only for a role that may not open recipes.
    const title = barTitleFor(pathSegments(route));
    if (title === null) return expect(expected).toBeNull();
    const exists: RecipeExists = () => Promise.resolve(true);
    const shown = await resolveBarTitle(title, role, exists);
    expect(shown.text).toBe(title.text);
  });

  it.each(['/recipes/not-an-id', '/recipes/123/edit', '/settings/other', '/nowhere'])(
    'has no title for %s',
    (route) => {
      expect(barTitleFor(pathSegments(route))).toBeNull();
    },
  );

  it('ignores a trailing slash', () => {
    expect(barTitleFor(pathSegments('/recipes/'))?.text).toBe('Recipes');
  });

  it('has one rule for each page and no empty title', () => {
    const routes = BAR_TITLES.map((rule) => rule.route);
    expect(new Set(routes).size).toBe(routes.length);
    for (const rule of BAR_TITLES) expect(rule.text.trim()).not.toBe('');
  });

  it('puts a data title in the page and a fixed title in the bar', () => {
    // Only the one-recipe page has a title that comes from data.
    const inPage = BAR_TITLES.filter((rule) => !rule.heading).map((rule) => rule.route);
    expect(inPage).toEqual(['/recipes/:recipe']);
  });
});

describe('resolveBarTitle', () => {
  function lookup(answer: boolean | Error) {
    const asked: string[] = [];
    const exists: RecipeExists = (id) => {
      asked.push(id);
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    };
    return { asked, exists };
  }

  const edit = barTitleFor(pathSegments(`/recipes/${ID}/edit`));
  const detail = barTitleFor(pathSegments(`/recipes/${ID}`));
  const list = barTitleFor(pathSegments('/recipes'));

  it.each([
    ['admin', true, true],
    ['editor', true, true],
    ['admin', false, false],
    ['editor', new Error('database down'), true],
    ['admin', new Error('timeout'), true],
    [undefined, true, false],
  ] as const)(
    'on the edit page, for %s when the lookup gives %s, the heading is %s',
    async (role, answer, heading) => {
      const { exists } = lookup(answer);
      const shown = await resolveBarTitle(edit as NonNullable<typeof edit>, role, exists);
      expect(shown).toEqual({ text: 'Edit recipe', heading });
    },
  );

  it.each([
    ['the one-recipe page', detail, { text: 'Recipe', heading: false }],
    ['the list', list, { text: 'Recipes', heading: true }],
  ])('makes no lookup for %s', async (_label, title, expected) => {
    const { asked, exists } = lookup(false);
    expect(await resolveBarTitle(title as NonNullable<typeof title>, 'admin', exists)).toEqual(
      expected,
    );
    expect(asked).toEqual([]);
  });
});

describe('the list of pages in this test', () => {
  const appDir = join(__dirname, '../../app/(app)');

  function filesNamed(name: string): string[] {
    return readdirSync(appDir, { recursive: true, encoding: 'utf8' })
      .map((file) => file.split('\\').join('/'))
      .filter((file) => (file === name || file.endsWith(`/${name}`)) && !file.startsWith('@'));
  }

  /** The route of a `page.tsx` or `loading.tsx` path, with `[id]` filled in. */
  function routeOf(file: string, name: string): string {
    const dir = file.slice(0, file.length - name.length).replace(/\/$/, '');
    return `/${dir.replace(/\[id\]/g, ID)}`;
  }

  it('names every page, so each one has a title decision', () => {
    const routes = filesNamed('page.tsx').map((file) => routeOf(file, 'page.tsx'));
    expect(PAGES.map(([route]) => route).sort()).toEqual(routes.sort());
  });

  /** The opening tag of `<Page ...>` in a page's source, or null when it has none. */
  function pageTag(source: string): string | null {
    return source.match(/<Page\b[\s\S]*?>\n/)?.[0] ?? null;
  }

  // The heading rule. A page with a fixed title lets the bar hold its `h1`, so
  // it passes no `title`. A page with a data title keeps its `h1`, so it does.
  // A page with no title in the bar draws no page at all: it redirects.
  it.each(PAGES)('%s keeps its h1 in the right place', (route, expected) => {
    const file = filesNamed('page.tsx').find(
      (candidate) => routeOf(candidate, 'page.tsx') === route,
    ) as string;
    const tag = pageTag(readFileSync(join(appDir, file), 'utf8'));
    if (expected === null) {
      expect(tag).toBeNull();
    } else if (expected.startsWith('H:')) {
      expect(tag).not.toBeNull();
      expect(tag).not.toMatch(/\btitle=/);
    } else {
      expect(tag).toMatch(/\btitle=/);
    }
  });

  // The same rule for the loading frames. A fixed title is in the bar, so the
  // frame has no heading. A data title has a placeholder in the frame.
  it('gives each loading frame the matching heading', () => {
    const loading = filesNamed('loading.tsx');
    expect(loading.length).toBeGreaterThan(0);
    for (const file of loading) {
      const route = routeOf(file, 'loading.tsx');
      const source = readFileSync(join(appDir, file), 'utf8');
      const expected = PAGES.find(([page]) => page === route)?.[1] ?? null;
      expect(source, route).not.toMatch(/<PageSkeleton[^>]*\btitle=/);
      if (expected?.startsWith('T:'))
        expect(source, route).toMatch(/<PageSkeleton[^>]*\btitlePlaceholder/);
      else expect(source, route).not.toMatch(/titlePlaceholder/);
    }
  });
});
