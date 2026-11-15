import Link from 'next/link';
import { Suspense } from 'react';
import type { MemberRole } from '../lib/auth/access';
import { tabsForRole } from '../lib/nav/tabs';
import { canManageRecipes } from '../lib/recipes/access';
import { AttentionBadge } from './attention-badge';
import { MainNav, type TabBadges } from './main-nav';
import { SignOutButton } from './sign-out-button';
import { Logo } from './ui/logo';
import './site-header.css';

/**
 * The navigation for signed-in pages: a tab bar on a phone and a top bar on
 * a wide screen. The app layout renders it once, so it stays in place while
 * pages change. The tabs shown are a convenience only: the pages and
 * row-level security decide who may see what.
 *
 * The count on the attention tab loads behind `Suspense`. It never delays the
 * page. If its query fails, the tab shows no count.
 *
 * A signed-in visitor who is not a member has no tabs. Pass no role and they
 * get a plain header with the logo, an account link, and sign out.
 */
export function SiteHeader({ role }: { role?: MemberRole }) {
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

  const badges: TabBadges = canManageRecipes(role)
    ? {
        attention: (
          <Suspense fallback={null}>
            <AttentionBadge />
          </Suspense>
        ),
      }
    : {};

  return (
    <header className="site-header has-tab-bar">
      <div className="site-header-inner">
        <Link href="/" className="site-logo">
          <Logo />
        </Link>
        <MainNav items={tabsForRole(role)} badges={badges} />
      </div>
    </header>
  );
}

/**
 * What shows for the first moments of a full page load, while the app shell
 * finds out who is signed in. It takes the same space as the real header, so
 * nothing jumps when the tabs arrive.
 */
export function SiteHeaderFallback() {
  return (
    <header className="site-header has-tab-bar" aria-hidden="true">
      <div className="site-header-inner">
        <span className="site-logo">
          <Logo />
        </span>
        <div className="main-nav" />
      </div>
    </header>
  );
}
