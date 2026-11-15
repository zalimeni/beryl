import Link from 'next/link';

/**
 * The words and links of the not-found page. The `app/(app)` and root
 * not-found pages both use it, so a missing page and a missing recipe look the
 * same. The page that uses it supplies the `h1`: `NOT_FOUND_TITLE`.
 *
 * The two sentences are in the house voice: a warm cook from the north of
 * England, used lightly. The link labels are plain.
 */
export const NOT_FOUND_TITLE = 'Nothing here, love.';

export function NotFoundContent() {
  return (
    <>
      <p>Happen the page has wandered off, or the address has a slip in it.</p>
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
