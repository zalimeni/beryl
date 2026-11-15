import { signOut } from '../app/auth/actions';
import { SubmitButton } from './submit-button';

export function SignOutButton() {
  return (
    <form action={signOut}>
      <SubmitButton className="btn btn-secondary" pendingLabel="Signing out…">
        Sign out
      </SubmitButton>
    </form>
  );
}
