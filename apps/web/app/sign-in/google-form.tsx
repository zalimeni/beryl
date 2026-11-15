import { signInWithGoogle } from './actions';

/** Starts Google sign-in. Works without JavaScript: it is a plain form. */
export function GoogleForm({ next }: { next: string }) {
  return (
    <form action={signInWithGoogle} className="stack">
      <input type="hidden" name="next" value={next} />
      <button type="submit" className="btn btn-secondary">
        Continue with Google
      </button>
    </form>
  );
}
