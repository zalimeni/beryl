// The main navigation: which tabs exist, who sees each one, and which one
// marks the current page. Pure.
//
// Like every role check in the app, this only chooses what to show. The pages
// and row-level security enforce access. A role must not see a tab for a
// page it cannot open, so each page checks its own roles against `TAB_ROLES`.

import { MEMBER_ROLES, type MemberRole } from '../auth/access';
import { RECIPE_EDITOR_ROLES } from '../recipes/access';
import { currentLink } from './current';

export type TabId = 'plan' | 'recipes' | 'groceries' | 'more';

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
  { id: 'more', href: '/settings', label: 'More' },
];

/**
 * Who may open each tab's page. Every member role sees every tab today; the
 * pages use these same lists in their own checks.
 */
export const TAB_ROLES: Readonly<Record<TabId, readonly MemberRole[]>> = {
  plan: RECIPE_EDITOR_ROLES,
  recipes: RECIPE_EDITOR_ROLES,
  groceries: MEMBER_ROLES,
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
  // Import is part of Recipes: it has no tab, so it marks the Recipes tab.
  const inImport = pathname === '/import' || pathname.startsWith('/import/');
  const found = currentLink(
    inImport ? '/recipes' : pathname,
    tabs.map((tab) => tab.href),
  );
  return found === null ? null : (tabs[found.index] ?? null);
}
