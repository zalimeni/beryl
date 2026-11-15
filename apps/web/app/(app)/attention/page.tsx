import { redirect } from 'next/navigation';
import { attentionTarget } from '../../../lib/nav/redirects';

// The needs-attention list is now the "To fix" section of the Import page.
// Old links and bookmarks land there, and a `?recipe=` pin is kept. The role
// check is the Import page's own.
export default async function AttentionRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(attentionTarget(await searchParams));
}
