// Who may use the recipe pages. Pure.
//
// This only decides what to show. Row-level security in the database is
// what enforces it: other roles read no recipe rows and cannot write any.

import type { MemberRole } from '../auth/access';

export const RECIPE_EDITOR_ROLES = ['admin', 'editor'] as const satisfies readonly MemberRole[];

export function canManageRecipes(role: MemberRole): boolean {
  return (RECIPE_EDITOR_ROLES as readonly MemberRole[]).includes(role);
}
