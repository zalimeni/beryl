import Link from 'next/link';
import { ROLE_LABELS, type MemberRole } from '../lib/auth/access';
import { canManageRecipes } from '../lib/recipes/access';
import { SignOutButton } from './sign-out-button';

/** Top bar for signed-in pages. Links shown here are a convenience only. */
export function SiteHeader({ role }: { role?: MemberRole }) {
  return (
    <header className="site-header">
      <nav aria-label="Main">
        <Link href="/">Beryl</Link>
        {role && canManageRecipes(role) ? <Link href="/recipes">Recipes</Link> : null}
        <Link href="/settings">Settings</Link>
        {role === 'admin' ? <Link href="/settings/members">Members</Link> : null}
      </nav>
      <div className="site-header-end">
        {role ? <span className="role-badge">{ROLE_LABELS[role]}</span> : null}
        <SignOutButton />
      </div>
    </header>
  );
}
