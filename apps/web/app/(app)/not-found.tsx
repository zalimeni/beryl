import type { Metadata } from 'next';
import { NOT_FOUND_TITLE, NotFoundContent } from '../../components/not-found-content';
import { CookPicture } from '../../components/ui/logo';
import { Page } from '../../components/ui/page';

export const metadata: Metadata = { title: 'Not found · Beryl' };

/**
 * A page that does not exist, or a recipe that does not exist or that the
 * viewer cannot see (`notFound()` from the recipe pages). It is the one `h1`
 * on the page: the bar shows no heading for an unknown address, and plain text
 * for a recipe address (see `lib/nav/bar-title.ts`).
 */
export default function NotFound() {
  return (
    <Page
      title={NOT_FOUND_TITLE}
      lead={<CookPicture pose="worried" className="logo-bust-centred" />}
    >
      <NotFoundContent />
    </Page>
  );
}
