import { RecentRunList } from '../../../components/recent-runs';
import type { RecentRuns } from '../../../lib/import-log/progress';
import './paprika.css';
import { PaprikaImport } from './paprika-import';

/**
 * The "From Paprika" section of the Import page. It explains the export, then
 * shows the client component that reads the file in the browser. The page adds
 * this one component and nothing else.
 */
export function PaprikaSection({ runs }: { runs: Promise<RecentRuns> }) {
  return (
    <section aria-labelledby="paprika-heading">
      <h2 id="paprika-heading">From Paprika</h2>
      <p>
        Got a shelf of recipes in Paprika? Bring the lot across in one go. Export them from Paprika,
        then choose the file here.
      </p>
      <ol>
        <li>
          In Paprika on a phone or tablet, open the menu, then Settings, then Export Recipes. Pick
          &ldquo;Paprika Recipe Format&rdquo; and tap Export. On a computer, choose File, then
          Export, and pick &ldquo;Paprika Recipe Format&rdquo;.
        </li>
        <li>Save the file somewhere you can find it. Its name ends in .paprikarecipes.</li>
        <li>Choose that file below.</li>
      </ol>
      <p className="hint">
        We read the title, ingredients, directions, notes, servings, times, source, categories and
        photo. Nutrition is left behind. A recipe you already have is replaced by the file&rsquo;s
        version, unless you have edited it. We ask about those at the end. Your notes, status, tags
        and picture stay.
      </p>
      <noscript>
        <p className="error">
          This import needs JavaScript. Turn it on to use it. The link import above works without
          it.
        </p>
      </noscript>
      <PaprikaImport runs={runs} />
      <RecentRunList runs={runs} source="paprika" />
    </section>
  );
}
