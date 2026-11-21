import type { Metadata } from 'next';
import { AppBar } from '../components/app-bar';
import { NOT_FOUND_TITLE, NotFoundContent } from '../components/not-found-content';
import { CookPicture } from '../components/ui/logo';
import { Page } from '../components/ui/page';

export const metadata: Metadata = { title: 'Not found · Beryl' };

/**
 * A not-found page for an address outside the signed-in app, such as one a
 * signed-out visitor reaches. It draws the bar itself, with the mark and the
 * name and no title, like the sign-in page, so the page's own `h1` is the only
 * one.
 */
export default function RootNotFound() {
  return (
    <>
      <AppBar showName />
      <Page
        title={NOT_FOUND_TITLE}
        lead={<CookPicture pose="worried" className="logo-bust-centred" />}
      >
        <NotFoundContent />
      </Page>
    </>
  );
}
