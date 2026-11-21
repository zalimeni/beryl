import { signOut } from '../app/auth/actions';
import { SubmitButton } from './submit-button';

/** Sign out. Recipe drafts on the device stay, to be offered on the next visit. */
export function SignOutButton() {
  return (
    <form action={signOut}>
      <SubmitButton className="btn btn-secondary" pendingLabel="Signing out…">
        Sign out
      </SubmitButton>
    </form>
  );
}
