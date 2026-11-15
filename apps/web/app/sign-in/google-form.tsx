import { SubmitButton } from '../../components/submit-button';
import { signInWithGoogle } from './actions';

/** Starts Google sign-in. Works without JavaScript: it is a plain form. */
export function GoogleForm({ next }: { next: string }) {
  return (
    <form action={signInWithGoogle} className="stack">
      <input type="hidden" name="next" value={next} />
      <SubmitButton className="btn btn-secondary" pendingLabel="Opening Google…">
        Continue with Google
      </SubmitButton>
    </form>
  );
}
