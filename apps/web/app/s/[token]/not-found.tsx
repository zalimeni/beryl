import { SharedBar } from './shared-bar';
import { Page } from '../../../components/ui/page';

/**
 * The one answer for every link that does not open: unknown, stopped,
 * malformed, or refused by the rate limit. It is a static page, so every case
 * gets the same status and the same words. It names no recipe and gives no
 * hint whether one exists. The words are plain.
 */
export default function SharedNotAvailable() {
  return (
    <>
      <SharedBar />
      <Page title="This link is not available">
        <p>The link may have been stopped, or the address may be wrong.</p>
        <p>If you think it should work, ask the person who sent it, or try again later.</p>
      </Page>
    </>
  );
}
