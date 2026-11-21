import { redirect } from 'next/navigation';
import { landingPath } from '../../lib/auth/access';
import { requireMember } from '../../lib/auth/session';

export default async function HomePage() {
  const member = await requireMember();
  // Every role has a landing page, so home is only a way through. Admins and
  // editors go to the recipe list, and the groceries role to the shopping list.
  redirect(landingPath(member.role));
}
