import Link from 'next/link';
import { CookPicture } from './ui/logo';
import { Page } from './ui/page';

/**
 * The words and buttons of the error page. The `app/(app)` error page and the
 * global error page both use it, so a failed page looks the same everywhere.
 *
 * An error stays plain (docs/voice.md): one sentence, with no lead-in. The
 * thrown error's message is never shown. A database error can carry details
 * that are not for the reader.
 */
export const ERROR_LINE = 'That did not load.';

interface ErrorContentProps {
  /** Loads the page again. The error page passes Next's `retry`. */
  onRetry: () => void;
  /**
   * True when the page has no `h1` of its own, so the sentence is the `h1`.
   * False when the app bar already holds the page's `h1`, so it is a paragraph.
   */
  heading: boolean;
}

export function ErrorContent({ onRetry, heading }: ErrorContentProps) {
  return (
    <Page
      title={heading ? ERROR_LINE : undefined}
      lead={<CookPicture pose="worried" size={120} className="logo-bust-centred" />}
    >
      {heading ? null : <p>{ERROR_LINE}</p>}
      <div className="form-actions">
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          Try again
        </button>
        <Link href="/recipes" className="btn btn-secondary">
          Recipes
        </Link>
      </div>
    </Page>
  );
}

/**
 * The error's `digest`, the id that matches it to the server logs, or
 * `undefined` when it has none. The digest is the only part of an error that
 * is logged in the browser.
 */
export function digestOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('digest' in error)) return undefined;
  const { digest } = error;
  return typeof digest === 'string' && digest !== '' ? digest : undefined;
}

/** Logs the error's digest, and nothing else from it. */
export function logDigest(error: unknown): void {
  const digest = digestOf(error);
  if (digest) console.error(`Page did not load. Digest: ${digest}`);
}
