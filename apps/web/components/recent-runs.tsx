'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import {
  asSeenHere,
  countsText,
  logHref,
  stateText,
  WATCH_INTERVAL_MS,
  type RecentRun,
} from '../lib/import-log/progress';
import { useImportRunner, useTabRun } from './import-runner';

/**
 * A section's runs as this screen sees them: the one it is making now is left
 * out, because its progress shows in the section itself.
 */
export function useShownRuns(runs: readonly RecentRun[]): RecentRun[] {
  const { runningId } = useImportRunner();
  const tabRun = useTabRun();
  return runs.filter((run) => run.id !== runningId).map((run) => asSeenHere(run, tabRun));
}

/** The newest runs of one source, under its section of the Import page. */
export function RecentRunList({
  runs,
  title = 'Recent imports',
}: {
  runs: readonly RecentRun[];
  title?: string;
}) {
  const shown = useShownRuns(runs);
  if (shown.length === 0) return null;
  return (
    <div className="recent-runs">
      <h3>{title}</h3>
      <ul>
        {shown.map((run) => (
          <li key={run.id}>
            <Link href={logHref(run.id)}>
              {run.label === null ? run.when : `${run.when}: ${run.label}`}
              <span>{`${stateText(run)}. ${countsText(run)}.`}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p>
        <Link href="/import/log">See all in the import log</Link>
      </p>
    </div>
  );
}

/**
 * Keep the page fresh while another screen is importing. An import this screen
 * makes needs no asking, and with nothing running there is none.
 */
export function WatchRuns({ runs }: { runs: readonly RecentRun[] }) {
  const router = useRouter();
  const elsewhere = useShownRuns(runs).some((run) => run.state === 'running');
  useEffect(() => {
    if (!elsewhere) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh();
    }, WATCH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [elsewhere, router]);
  return null;
}
