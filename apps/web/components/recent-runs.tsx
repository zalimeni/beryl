'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Suspense, use, useEffect, type ReactNode } from 'react';
import {
  asSeenHere,
  countsText,
  logHref,
  runToCarryOn,
  stateText,
  type RecentRun,
  type RecentRuns,
} from '../lib/import-log/progress';
import type { RunSource } from '../lib/import-log/format';
import { watchRuns } from '../lib/import-log/run-control';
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

interface Listed {
  /** Read after the page is drawn, so the importers never wait for it. */
  runs: Promise<RecentRuns>;
  source: RunSource;
}

function List({ runs, source, title }: Listed & { title: string }) {
  const shown = useShownRuns(use(runs)[source]);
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

/** The newest runs of one source, under its section of the Import page. */
export function RecentRunList({
  title = 'Recent imports',
  ...listed
}: Listed & { title?: string }) {
  return (
    <Suspense fallback={null}>
      <List {...listed} title={title} />
    </Suspense>
  );
}

function Shares({ runs }: Pick<Listed, 'runs'>) {
  if (use(runs).shared.length === 0) return null;
  return (
    <section aria-labelledby="shared-heading">
      <h2 id="shared-heading">From your phone</h2>
      <List runs={runs} source="shared" title="Recent shares" />
    </section>
  );
}

/** Shares have no input on the page, so their section shows only when there are some. */
export function SharedRuns({ runs }: Pick<Listed, 'runs'>) {
  return (
    <Suspense fallback={null}>
      <Shares runs={runs} />
    </Suspense>
  );
}

function Stopped({ runs, source, children }: Listed & { children: (run: RecentRun) => ReactNode }) {
  const stopped = runToCarryOn(useShownRuns(use(runs)[source]));
  return stopped === null ? null : children(stopped);
}

/** What a section offers when its newest run stopped. */
export function StoppedRun(props: Listed & { children: (run: RecentRun) => ReactNode }) {
  return (
    <Suspense fallback={null}>
      <Stopped {...props} />
    </Suspense>
  );
}

function Watch({ runs }: Pick<Listed, 'runs'>) {
  const router = useRouter();
  const { paprika, instagram } = use(runs);
  const elsewhere = useShownRuns([...paprika, ...instagram]).some((run) => run.state === 'running');
  useEffect(() => {
    return watchRuns(elsewhere, () => router.refresh(), {
      visible: () => document.visibilityState === 'visible',
      every: (ms, run) => {
        const timer = setInterval(run, ms);
        return () => clearInterval(timer);
      },
    });
  }, [elsewhere, router]);
  return null;
}

/**
 * Keep the page fresh while another screen is importing. An import this screen
 * makes needs no asking, and with nothing running there is none.
 */
export function WatchRuns({ runs }: Pick<Listed, 'runs'>) {
  return (
    <Suspense fallback={null}>
      <Watch runs={runs} />
    </Suspense>
  );
}
