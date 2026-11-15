// The main navigation: which tabs exist, who sees each one, and which one
// marks the current page. Pure.
//
// Like every role check in the app, this only chooses what to show. The pages
// and row-level security enforce access. A role must not see a tab for a
// page it cannot open, so each page checks its own roles against `TAB_ROLES`.

import { MEMBER_ROLES, type MemberRole } from '../auth/access';
import { RECIPE_EDITOR_ROLES } from '../recipes/access';
import { currentLink } from './current';

export type TabId = 'plan' | 'recipes' | 'groceries' | 'attention' | 'more';

export interface Tab {
  id: TabId;
  href: string;
  label: string;
}

/** Every tab, in the order they are shown. */
export const TABS: readonly Tab[] = [
  { id: 'plan', href: '/plan', label: 'Plan' },
  { id: 'recipes', href: '/recipes', label: 'Recipes' },
  { id: 'groceries', href: '/groceries', label: 'Groceries' },
  { id: 'attention', href: '/attention', label: 'Needs attention' },
  { id: 'more', href: '/settings', label: 'More' },
];

/**
 * Who may open each tab's page. Plan follows the recipe roles: the members
 * page says the groceries role uses the grocery list only. The pages use
 * these same lists in their own checks.
 */
export const TAB_ROLES: Readonly<Record<TabId, readonly MemberRole[]>> = {
  plan: RECIPE_EDITOR_ROLES,
  recipes: RECIPE_EDITOR_ROLES,
  groceries: MEMBER_ROLES,
  attention: RECIPE_EDITOR_ROLES,
  more: MEMBER_ROLES,
};

/** The tabs a role may see. A viewer with no role sees none. */
export function tabsForRole(role: MemberRole | undefined): Tab[] {
  if (role === undefined) return [];
  return TABS.filter((tab) => TAB_ROLES[tab.id].includes(role));
}

/**
 * The tab that marks `pathname`: the tab for the page itself, or for the
 * section the page is in, such as a recipe under Recipes or Appearance under
 * More. Returns null when no tab matches, for example on the home page.
 */
export function activeTab(pathname: string, tabs: readonly Tab[]): Tab | null {
  const found = currentLink(
    pathname,
    tabs.map((tab) => tab.href),
  );
  return found === null ? null : (tabs[found.index] ?? null);
}
