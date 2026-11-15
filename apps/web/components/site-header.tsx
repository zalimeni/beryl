import Link from 'next/link';
import type { MemberRole } from '../lib/auth/access';
import { getAttentionSummary } from '../lib/attention/summary';
import { tabsForRole } from '../lib/nav/tabs';
import { canManageRecipes } from '../lib/recipes/access';
import { MainNav, type NavItem } from './main-nav';
import { SignOutButton } from './sign-out-button';
import { Logo } from './ui/logo';
import './site-header.css';

/**
 * The navigation for signed-in pages: a tab bar on a phone and a top bar on
 * a wide screen. The tabs shown are a convenience only: the pages and
 * row-level security decide who may see what.
 *
 * The needs-attention count comes from one query per request, shared with the
 * page itself. If it fails, the tab shows no badge and the page still loads.
 *
 * A signed-in visitor who is not a member has no tabs. Pass no role and they
 * get a plain header with the logo, an account link, and sign out.
 */
export async function SiteHeader({ role }: { role?: MemberRole }) {
  if (role === undefined) {
    return (
      <header className="site-header site-header-minimal">
        <div className="site-header-inner">
          <Link href="/" className="site-logo">
            <Logo />
          </Link>
          <div className="site-header-end">
            <Link href="/settings/account" className="link-block">
              Account
            </Link>
            <SignOutButton />
          </div>
        </div>
      </header>
    );
  }

  const summary = canManageRecipes(role) ? await getAttentionSummary() : null;
  const items: NavItem[] = tabsForRole(role).map((tab) =>
    tab.id === 'attention' ? { ...tab, badgeCount: summary?.badgeCount ?? 0 } : tab,
  );

  return (
    <header className="site-header has-tab-bar">
      <div className="site-header-inner">
        <Link href="/" className="site-logo">
          <Logo />
        </Link>
        <MainNav items={items} />
      </div>
    </header>
  );
}
