import type { Metadata } from 'next';
import { safeNextPath } from '../../lib/auth/access';
import { SignInForm } from './sign-in-form';

export const metadata: Metadata = { title: 'Sign in · Beryl' };

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { next } = await searchParams;
  return (
    <main className="page">
      <h1>Sign in</h1>
      <p>We will email you a one-time code. There is no password.</p>
      <SignInForm next={safeNextPath(next)} />
    </main>
  );
}
