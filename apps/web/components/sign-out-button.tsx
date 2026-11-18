'use client';

import { signOut } from '../app/auth/actions';
import { clearAllDrafts } from '../lib/recipes/draft';
import { SubmitButton } from './submit-button';

/**
 * Sign out. Before the form posts, clear the recipe drafts kept on this
 * device, so the next person on a shared device does not see unsaved text.
 * Without JavaScript the form still signs out, and the drafts stay.
 */
export function SignOutButton() {
  return (
    <form action={signOut} onSubmit={clearDeviceDrafts}>
      <SubmitButton className="btn btn-secondary" pendingLabel="Signing out…">
        Sign out
      </SubmitButton>
    </form>
  );
}

function clearDeviceDrafts(): void {
  try {
    // Sign-out goes ahead even when storage is blocked or throws.
    clearAllDrafts(window.localStorage);
  } catch {
    // Reading `localStorage` itself can throw when storage is blocked.
  }
}
