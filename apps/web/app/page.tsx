import { redirect } from 'next/navigation';
import { SiteHeader } from '../components/site-header';
import { Page } from '../components/ui/page';
import { ROLE_LABELS } from '../lib/auth/access';
import { requireMember } from '../lib/auth/session';
import { canManageRecipes } from '../lib/recipes/access';

export default async function HomePage() {
  const member = await requireMember();
  // Members who work with recipes start on the recipe list. The groceries
  // role has no recipe access, so it stays here. Redirecting it would loop.
  if (canManageRecipes(member.role)) redirect('/recipes');
  return (
    <>
      <SiteHeader role={member.role} />
      <Page title="Beryl">
        <p>Meal planning and grocery management for the family.</p>
        <p>
          {member.displayName ? `Signed in as ${member.displayName}. ` : ''}
          Your role is {ROLE_LABELS[member.role]}.
        </p>
      </Page>
    </>
  );
}
