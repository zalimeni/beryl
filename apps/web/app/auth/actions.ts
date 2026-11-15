'use server';

import { redirect } from 'next/navigation';
import { createClient } from '../../lib/supabase/server';

/** Sign out on this device only. Other devices stay signed in. */
export async function signOut(): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut({ scope: 'local' });
  if (error) {
    // The local cookies are cleared even when the server call fails.
    console.error('sign-out failed', { code: error.code, status: error.status });
  }
  redirect('/sign-in');
}
