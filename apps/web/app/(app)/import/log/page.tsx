import type { Metadata } from 'next';
import Link from 'next/link';
import { Page } from '../../../../components/ui/page';
import { SubmitButton } from '../../../../components/submit-button';
import { loadHouseholdTimeZone } from '../../../../lib/attention/queries';
import { formatDate } from '../../../../lib/attention/dates';
import { requireRole } from '../../../../lib/auth/session';
import {
  canUndo,
  confirmLine,
  REASON_LABELS,
  runCounts,
  runTitle,
  undoneLine,
  type RunSummary,
} from '../../../../lib/import-log/format';
import { isRunId } from '../../../../lib/import-log/ids';
import { listRuns, previewUndo } from '../../../../lib/import-log/queries';
import { RECIPE_EDITOR_ROLES } from '../../../../lib/recipes/access';
import '../../recipes/recipes.css';
import { undoImportAction } from './actions';

export const metadata: Metadata = { title: 'Import log · Beryl' };
export const dynamic = 'force-dynamic';

type Params = Record<string, string | string[] | undefined>;
const first = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value;

/** "9.3.1" from the address: removed, kept, ingredients. Anything else is no notice. */
function parseUndone(value: string | undefined): [number, number, number] | null {
  const match = /^(\d{1,5})\.(\d{1,5})\.(\d{1,5})$/.exec(value ?? '');
  return match === null ? null : [Number(match[1]), Number(match[2]), Number(match[3])];
}

export default async function ImportLogPage({ searchParams }: { searchParams: Promise<Params> }) {
  const [viewer, params] = await Promise.all([requireRole(RECIPE_EDITOR_ROLES), searchParams]);
  const [runs, timeZone] = await Promise.all([
    listRuns(viewer.userId, first(params.show)),
    loadHouseholdTimeZone(),
  ]);
  const runParam = first(params.run);
  const confirmId = isRunId(runParam) ? runParam : null;
  const undone = parseUndone(first(params.undone));
  const failed = first(params.failed) === '1';

  return (
    <Page back={{ href: '/import', label: 'Import' }}>
      <section aria-labelledby="log-heading">
        <h2 id="log-heading">Import log</h2>
        <p className="hint">
          Every import is listed here. Undo removes the recipes an import added, unless someone has
          changed them since. A recipe an import replaced stays as it is.
        </p>
        {undone !== null ? (
          <p className="success" role="status">
            There we are. Undone: {undone[0]} removed, {undone[1]} kept because they changed
            {undone[2] > 0 ? `, ${undone[2]} catalog ingredients removed` : ''}.
          </p>
        ) : null}
        {failed ? (
          <p className="error" role="alert">
            The undo did not go through, and nothing was removed. Try again.
          </p>
        ) : null}
        {runs.length === 0 ? (
          <p>No imports in the book yet. Bring some recipes in and they will be listed here.</p>
        ) : (
          <ul className="card-list">
            {runs.map((run) => (
              <RunItem key={run.id} run={run} timeZone={timeZone} confirming={run.id === confirmId}>
                {run.id === confirmId ? <ConfirmUndo runId={run.id} /> : null}
              </RunItem>
            ))}
          </ul>
        )}
      </section>
    </Page>
  );
}

function RunItem({
  run,
  timeZone,
  confirming,
  children,
}: {
  run: RunSummary;
  timeZone: string | null;
  confirming: boolean;
  children: React.ReactNode;
}) {
  const undoneText = undoneLine(run);
  return (
    <li className="card" id={`run-${run.id}`}>
      <h3>{runTitle(run)}</h3>
      <p className="hint">
        <time dateTime={run.createdAt}>{formatDate(run.createdAt, timeZone)}</time>
        {run.who !== null ? `, ${run.who}` : ''}
      </p>
      <ul>
        {runCounts(run).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {run.unfinished ? (
        <p>
          {run.unfinished.state === 'running' ? 'Still importing' : 'Stopped'}, after{' '}
          {run.unfinished.done} of {run.unfinished.total}. <Link href="/import">Go to Import</Link>
        </p>
      ) : null}
      {undoneText !== null ? <p>{undoneText}</p> : null}
      {canUndo(run) && run.unfinished?.state !== 'running' && !confirming ? (
        <Link href={`/import/log?run=${run.id}`}>Undo this import</Link>
      ) : null}
      {children}
    </li>
  );
}

/** The confirm step: what would be deleted, and the changed recipes to tick. */
async function ConfirmUndo({ runId }: { runId: string }) {
  const preview = await previewUndo(runId);
  if (!preview.ok) {
    return (
      <p className="error" role="alert">
        {preview.message}
      </p>
    );
  }
  const { value } = preview;
  return (
    <form action={undoImportAction}>
      <input type="hidden" name="run" value={runId} />
      <p>{confirmLine(value)}</p>
      {value.changed.length > 0 ? (
        <fieldset>
          <legend>Changed since the import. Kept unless you tick them.</legend>
          {value.changed.map((recipe) => (
            <label key={recipe.id} className="check">
              <input type="checkbox" name="include" value={recipe.id} /> {recipe.title} (
              {REASON_LABELS[recipe.reason] ?? 'changed'})
            </label>
          ))}
          <p className="hint">
            The count above is for the untouched recipes. Any you tick are deleted too, with their
            planned and cooked meals.
          </p>
        </fieldset>
      ) : null}
      <SubmitButton pendingLabel="Undoing">Delete and undo</SubmitButton>{' '}
      <Link href="/import/log">Cancel</Link>
    </form>
  );
}
