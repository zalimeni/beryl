import Link from 'next/link';

/** A plain pointer to the Import page. It is not in the cook's voice. */
export function ImportHint() {
  return (
    <p className="hint">
      Or <Link href="/import">import it from a link</Link>.
    </p>
  );
}
