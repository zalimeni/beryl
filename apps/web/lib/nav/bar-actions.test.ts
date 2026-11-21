import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MEMBER_ROLES, type MemberRole } from '../auth/access';
import { BAR_ACTIONS, barActionFor, resolveBarAction } from './bar-actions';
import type { RecipeExists } from './route-match';

const ID = '3f2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6b';
const segments = (path: string) => path.split('/').filter(Boolean);

type Expected = Partial<Record<MemberRole, string>> | null;

/**
 * Every page of the signed-in app, and the action it shows in the app bar for
 * each role: `label -> href`. A role that is missing, or a page with `null`,
 * shows no action. A new page must be added here, so each page gets a decision.
 */
const PAGES: readonly (readonly [route: string, expected: Expected])[] = [
  ['/', null],
  ['/attention', null],
  ['/groceries', null],
  ['/import', null],
  ['/plan', null],
  ['/plan/add', null],
  ['/recipes', { admin: 'Add recipe -> /recipes/new', editor: 'Add recipe -> /recipes/new' }],
  [
    `/recipes/${ID}`,
    {
      admin: `Edit -> /recipes/${ID}/edit`,
      editor: `Edit -> /recipes/${ID}/edit`,
    },
  ],
  [`/recipes/${ID}/edit`, null],
  ['/recipes/import', null],
  ['/recipes/new', null],
  ['/settings', null],
  ['/settings/account', null],
  ['/settings/about', null],
  ['/settings/appearance', null],
  ['/settings/devices', null],
  ['/settings/household', null],
  ['/settings/members', null],
  ['/settings/preferences', null],
];

const CASES = PAGES.flatMap(([route, expected]) =>
  MEMBER_ROLES.map((role) => [route, role, expected?.[role] ?? null] as const),
);

describe('barActionFor', () => {
  it.each(CASES)('%s for %s shows %j', (route, role, expected) => {
    const action = barActionFor(segments(route), role);
    expect(action === null ? null : `${action.label} -> ${action.href}`).toBe(expected);
  });

  it.each(['/nope', '/recipes/new/extra', '/settings/unknown/deep', '/import/unknown'])(
    'shows no action, primary or secondary, on the unknown route %s',
    (route) => {
      for (const role of MEMBER_ROLES) {
        expect(barActionFor(segments(route), role)).toBeNull();
      }
    },
  );

  it('shows no action to a viewer with no role', () => {
    expect(barActionFor(segments('/recipes'), undefined)).toBeNull();
  });

  it.each(['/recipes/new', '/recipes/import', '/recipes/not-an-id', '/recipes/123'])(
    'does not treat %s as a recipe id',
    (route) => {
      expect(barActionFor(segments(route), 'admin')?.label).not.toBe('Edit');
    },
  );

  it('ignores a trailing slash', () => {
    expect(barActionFor(segments('/recipes/'), 'editor')?.label).toBe('Add recipe');
  });

  it('has one rule for each page, so a page has at most one action', () => {
    const routes = BAR_ACTIONS.map((rule) => rule.route);
    expect(new Set(routes).size).toBe(routes.length);
  });
});

/**
 * The secondary action each page shows beside its primary one, for each role:
 * `label -> href`. A page that is not here shows none to anyone.
 */
const SECONDARY: Readonly<Record<string, Partial<Record<MemberRole, string>>>> = {
  '/recipes': { admin: 'Import from web -> /import', editor: 'Import from web -> /import' },
};

const SECONDARY_CASES = PAGES.flatMap(([route]) =>
  MEMBER_ROLES.map((role) => [route, role, SECONDARY[route]?.[role] ?? null] as const),
);

describe('the secondary action', () => {
  it.each(SECONDARY_CASES)('%s for %s shows %j', (route, role, expected) => {
    const second = barActionFor(segments(route), role)?.secondary ?? null;
    expect(second === null ? null : `${second.label} -> ${second.href}`).toBe(expected);
  });

  it('leads to the Import tab from the recipe list, with the tab picture', () => {
    expect(barActionFor(segments('/recipes'), 'editor')?.secondary).toEqual({
      label: 'Import from web',
      href: '/import',
      icon: 'import',
    });
  });

  it('never stands alone: only a primary action carries one', () => {
    for (const [route] of PAGES) {
      for (const role of MEMBER_ROLES) {
        const action = barActionFor(segments(route), role);
        if (action === null) {
          expect(barActionFor(segments(route), role)?.secondary ?? null).toBeNull();
        } else {
          expect(action.label).not.toBe('');
        }
      }
    }
    expect(barActionFor(segments('/recipes'), 'groceries')).toBeNull();
  });

  it('is hidden from a role that sees the primary action but may not use it', () => {
    const rule = BAR_ACTIONS.find((candidate) => candidate.secondary !== undefined);
    expect(rule).toBeDefined();
    // Every role that sees a secondary action is in that action's own list.
    for (const role of MEMBER_ROLES) {
      const second = barActionFor(segments('/recipes'), role)?.secondary ?? null;
      expect(second !== null).toBe(
        Boolean(rule?.roles.includes(role) && rule.secondary?.roles.includes(role)),
      );
    }
  });

  it('has a label, because the label is the name of an icon button', () => {
    for (const rule of BAR_ACTIONS) {
      if (rule.secondary) expect(rule.secondary.label.trim()).not.toBe('');
    }
  });
});

describe('resolveBarAction', () => {
  const edit = barActionFor(segments(`/recipes/${ID}`), 'admin');
  const add = barActionFor(segments('/recipes'), 'admin');

  /** A lookup that records the ids it was asked about. */
  function lookup(answer: boolean | Error) {
    const asked: string[] = [];
    const exists: RecipeExists = (id) => {
      asked.push(id);
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    };
    return { asked, exists };
  }

  it.each([
    ['the recipe exists', true, 'Edit -> /recipes/' + ID + '/edit'],
    ['the recipe is missing or hidden', false, null],
    ['the lookup fails', new Error('database down'), null],
  ])('for a recipe action, when %s, shows %j', async (_label, answer, expected) => {
    const { asked, exists } = lookup(answer);
    const action = await resolveBarAction(edit, exists);
    expect(action === null ? null : `${action.label} -> ${action.href}`).toBe(expected);
    expect(asked).toEqual([ID]);
  });

  it('keeps an action that is not for a recipe, with no lookup', async () => {
    const { asked, exists } = lookup(false);
    expect(await resolveBarAction(add, exists)).toEqual(add);
    expect(asked).toEqual([]);
  });

  it('keeps no action as no action, with no lookup', async () => {
    const { asked, exists } = lookup(true);
    expect(await resolveBarAction(null, exists)).toBeNull();
    expect(asked).toEqual([]);
  });

  it.each([
    ['/recipes', null],
    [`/recipes/${ID}`, ID],
    [`/recipes/${ID}/edit`, null],
  ])('names the recipe an action is for: %s -> %j', (route, expected) => {
    expect(barActionFor(segments(route), 'admin')?.recipeId ?? null).toBe(expected);
  });
});

describe('the list of pages in this test', () => {
  const appDir = join(__dirname, '../../app/(app)');

  /** The path of every `page.tsx` in the group, with `[id]` filled in. */
  function pageRoutes(): string[] {
    return readdirSync(appDir, { recursive: true, encoding: 'utf8' })
      .map((file) => file.split('\\').join('/'))
      .filter((file) => file.endsWith('page.tsx') && !file.startsWith('@'))
      .map((file) => file.replace(/(^|\/)page\.tsx$/, ''))
      .map((dir) => `/${dir.replace(/\[id\]/g, ID)}`);
  }

  it('names every page, so each one has a decision', () => {
    expect(PAGES.map(([route]) => route).sort()).toEqual(pageRoutes().sort());
  });
});
