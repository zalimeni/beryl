import { SiteHeader } from '../components/site-header';
import { ROLE_LABELS } from '../lib/auth/access';
import { requireMember } from '../lib/auth/session';

export default async function HomePage() {
  const member = await requireMember();
  return (
    <>
      <SiteHeader role={member.role} />
      <main className="page">
        <h1>Beryl</h1>
        <p>Meal planning and grocery management for the family.</p>
        <p>
          {member.displayName ? `Signed in as ${member.displayName}. ` : ''}
          Your role is {ROLE_LABELS[member.role]}.
        </p>
      </main>
    </>
  );
}
