import { ROLE_LABELS, type MemberRole } from '../lib/auth/access';
import { getAttentionSummary } from '../lib/attention/summary';
import { canManageRecipes } from '../lib/recipes/access';
import { HeaderNav, type NavItem } from './header-nav';
import { SignOutButton } from './sign-out-button';
import './site-header.css';

/**
 * Top bar for signed-in pages. Links shown here are a convenience only: the
 * pages and row-level security decide who may see what.
 *
 * The needs-attention count comes from one query per request, shared with the
 * page itself. If it fails, the link shows no badge and the page still loads.
 */
export async function SiteHeader({ role }: { role?: MemberRole }) {
  const managesRecipes = role !== undefined && canManageRecipes(role);
  const summary = managesRecipes ? await getAttentionSummary() : null;

  const items: NavItem[] = [{ href: '/', label: 'Beryl' }];
  if (managesRecipes) {
    items.push({ href: '/recipes', label: 'Recipes' });
    items.push({
      href: '/attention',
      label: 'Needs attention',
      badgeCount: summary?.badgeCount ?? 0,
    });
  }
  items.push({ href: '/settings', label: 'Settings' });
  if (role === 'admin') items.push({ href: '/settings/members', label: 'Members' });
  items.push({ href: '/settings/account', label: 'Account' });

  return (
    <header className="site-header">
      <HeaderNav items={items} />
      <div className="site-header-end">
        {role ? <span className="role-badge">{ROLE_LABELS[role]}</span> : null}
        <SignOutButton />
      </div>
    </header>
  );
}
