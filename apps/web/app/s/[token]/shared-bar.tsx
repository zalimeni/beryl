import Link from 'next/link';
import './share.css';

/**
 * The top of the public page. The name is plain text. The one link goes to
 * sign-in: nothing here leads into the app.
 */
export function SharedBar() {
  return (
    <header className="share-bar">
      <span className="share-name">Beryl</span>
      <Link href="/sign-in">Sign in</Link>
    </header>
  );
}
