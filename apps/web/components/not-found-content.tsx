import Link from 'next/link';
import { VOICE } from '../lib/voice/phrases';

/**
 * The words and links of the not-found page. The `app/(app)` and root
 * not-found pages both use it, so a missing page and a missing recipe look the
 * same. The page that uses it supplies the `h1`: `NOT_FOUND_TITLE`.
 *
 * The two sentences are in the house voice (docs/voice.md). The link labels
 * are plain.
 */
export const NOT_FOUND_TITLE = VOICE.notFoundTitle;

export function NotFoundContent() {
  return (
    <>
      <p>{VOICE.notFoundLine}</p>
      <div className="form-actions">
        <Link href="/recipes" className="btn btn-primary">
          Recipes
        </Link>
        <Link href="/" className="btn btn-secondary">
          Home
        </Link>
      </div>
    </>
  );
}
