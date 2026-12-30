import { RecentRunList } from '../../../components/recent-runs';
import type { RecentRuns } from '../../../lib/import-log/progress';
import { InstagramImport } from './instagram-import';
import { RereadTitles } from './reread-titles';

/**
 * The "From Instagram" section of the Import page. It explains the export,
 * then shows the client component that reads the file in the browser.
 */
export function InstagramSection({ runs }: { runs: Promise<RecentRuns> }) {
  return (
    <section aria-labelledby="instagram-heading">
      <h2 id="instagram-heading">From Instagram</h2>
      <p>
        Saved recipes in an Instagram collection? We can read them from your Instagram export. Ask
        Instagram for the export first. It can take a while to arrive.
      </p>
      <ol>
        <li>
          In Instagram, open Accounts Center, then Your information and permissions, then Export
          your information. Choose Create export, then Export to device.
        </li>
        <li>
          Choose Customise information and pick Saved only. Set the date range to All time and the
          format to JSON.
        </li>
        <li>
          When the export is ready, download the .zip. Choose it below, with the collection name.
        </li>
      </ol>
      <p className="hint">
        We read the caption of each public post. A caption with an ingredient list becomes a recipe
        to try. We read 50 posts at a time. Posts you already have are read again and replace the
        saved recipe, unless you have edited it. We ask about those at the end.
      </p>
      <noscript>
        <p className="error">This import needs JavaScript. Turn it on to use it.</p>
      </noscript>
      <InstagramImport runs={runs} />
      <RereadTitles />
      <RecentRunList runs={runs} source="instagram" />
    </section>
  );
}
