import { redirect } from 'next/navigation';
import { LANDING_PATH } from '../../lib/auth/access';
import { requireMember } from '../../lib/auth/session';

export default async function HomePage() {
  await requireMember();
  // Home is only a way through to the recipe list.
  redirect(LANDING_PATH);
}
