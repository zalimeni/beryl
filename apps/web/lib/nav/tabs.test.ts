import { describe, expect, it } from 'vitest';
import { MEMBER_ROLES, type MemberRole } from '../auth/access';
import { canManageRecipes } from '../recipes/access';
import { activeTab, TAB_ROLES, TABS, tabsForRole, type TabId } from './tabs';

const ids = (role: MemberRole | undefined) => tabsForRole(role).map((tab) => tab.id);

describe('tabsForRole', () => {
  it.each([
    ['admin', ['plan', 'recipes', 'groceries', 'import', 'more']],
    ['editor', ['plan', 'recipes', 'groceries', 'import', 'more']],
    ['groceries', ['groceries', 'more']],
    [undefined, []],
  ] as const)('%s sees %j', (role, expected) => {
    expect(ids(role)).toEqual(expected);
  });

  it('keeps the tabs in their fixed order', () => {
    const order = TABS.map((tab) => tab.id);
    for (const role of MEMBER_ROLES) {
      const shown = ids(role);
      expect(shown).toEqual(order.filter((id) => shown.includes(id)));
    }
  });

  it('shows the recipe and import tabs to exactly the roles that manage recipes', () => {
    for (const role of MEMBER_ROLES) {
      expect(ids(role).includes('recipes')).toBe(canManageRecipes(role));
      expect(ids(role).includes('import')).toBe(canManageRecipes(role));
    }
  });

  it('gives every role the More tab, so each can reach account and sign out', () => {
    for (const role of MEMBER_ROLES) expect(ids(role)).toContain('more');
  });

  it('lists a role for every tab', () => {
    for (const tab of TABS) expect(TAB_ROLES[tab.id].length).toBeGreaterThan(0);
  });

  it('puts Import where Needs attention was, and keeps the other four', () => {
    expect(TABS.map((tab) => tab.label)).toEqual([
      'Plan',
      'Recipes',
      'Groceries',
      'Import',
      'More',
    ]);
    expect(TABS.find((tab) => tab.id === 'import')?.href).toBe('/import');
  });

  it('shows Import to admin and editor, and not to the groceries role', () => {
    expect(ids('admin')).toContain('import');
    expect(ids('editor')).toContain('import');
    expect(ids('groceries')).not.toContain('import');
  });

  it('has five tabs with unique paths', () => {
    expect(TABS).toHaveLength(5);
    expect(new Set(TABS.map((tab) => tab.href)).size).toBe(5);
  });
});

describe('activeTab', () => {
  const tabs = tabsForRole('admin');
  const idOf = (path: string) => activeTab(path, tabs)?.id ?? null;

  it.each([
    ['/plan', 'plan'],
    ['/recipes', 'recipes'],
    ['/groceries', 'groceries'],
    ['/import', 'import'],
    ['/settings', 'more'],
    ['/recipes/', 'recipes'],
  ] as const)('%s marks %s', (path, id) => {
    expect(idOf(path)).toBe(id);
  });

  it.each([
    ['/recipes/abc', 'recipes'],
    ['/recipes/abc/edit', 'recipes'],
    ['/import/to-fix', 'import'],
    ['/recipes/new', 'recipes'],
    ['/import/anything', 'import'],
    ['/settings/account', 'more'],
    ['/settings/members', 'more'],
    ['/settings/household', 'more'],
    ['/settings/preferences', 'more'],
    ['/settings/appearance', 'more'],
  ] as const satisfies readonly (readonly [string, TabId])[])(
    '%s marks its section tab %s',
    (path, id) => {
      expect(idOf(path)).toBe(id);
    },
  );

  it.each([
    ['/'],
    ['/sign-in'],
    ['/no-access'],
    ['/planning'],
    ['/recipesx'],
    ['/importer'],
    ['/attention'],

    [''],
  ])('%j marks no tab', (path) => {
    expect(idOf(path)).toBeNull();
  });

  it('marks nothing when the role has no tab for the page', () => {
    expect(activeTab('/recipes', tabsForRole('groceries'))).toBeNull();
  });

  it('marks the More tab for account pages, which every role may open', () => {
    expect(activeTab('/settings/account', tabsForRole('groceries'))?.id).toBe('more');
  });
});
