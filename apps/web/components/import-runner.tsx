'use client';

// The imports that are running. This provider is in the signed-in layout, so
// an import carries on, and keeps its result, while the person is on another
// page. Closing or reloading the app stops it: the run's progress in the
// database then offers to carry on. See docs/import-log.md.

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type Dispatch,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from 'react';
import { importChangedAction } from '../app/(app)/import/run-actions';
import type { RunReport } from '../lib/instagram/run';
import type { Choice } from '../lib/instagram/review';
import { postStep } from '../lib/import-log/step-client';
import type { Progress } from '../lib/paprika/run';
import type { AskedRecipe, Outcome, Totals } from '../lib/paprika/summary';
import { idleImportForm, type ImportFormState } from '../lib/recipes/import/state';
import './import-runner.css';

export const BUSY_MESSAGE =
  'An import is already running. Wait for it to finish, then start this one.';

export type PaprikaView =
  | { kind: 'idle'; error: string | null }
  | { kind: 'running'; progress: Progress; stopping: boolean }
  | {
      kind: 'finished';
      outcome: Outcome;
      totals: Totals;
      message: string | null;
      status: 'keep' | 'to_try';
      /** True when this pass carried on an earlier one, so its counts are for the rest only. */
      carried: boolean;
      /** Edited recipes found again, waiting for the person's choice. */
      asked: AskedRecipe[];
    };

/** What the review pass needs from the first one. */
export interface PaprikaFile {
  file: File;
  status: 'keep' | 'to_try';
  excludeFromFixtures: boolean;
}

export type InstagramView =
  | { kind: 'idle'; error: string | null; names: string[] }
  | { kind: 'running'; reached: number; total: number; waiting?: true }
  /** `runId` is set when the stopped run can be carried on from its stored links. */
  | {
      kind: 'finished';
      report: RunReport;
      runId: string | null;
      /** True when the report is for the part read after a reload only. */
      carried: boolean;
    };

export interface LinkRead {
  state: ImportFormState;
  pending: boolean;
}

type Set<T> = Dispatch<SetStateAction<T>>;

export interface ImportRunner {
  paprika: PaprikaView;
  setPaprika: Set<PaprikaView>;
  paprikaChoices: Record<string, Choice>;
  setPaprikaChoices: Set<Record<string, Choice>>;
  paprikaFile: RefObject<PaprikaFile | null>;
  /** Cancels the running Paprika import. */
  paprikaAbort: RefObject<AbortController | null>;

  instagram: InstagramView;
  setInstagram: Set<InstagramView>;
  instagramStart: number;
  setInstagramStart: Set<number>;
  collection: string;
  setCollection: Set<string>;
  choices: Record<string, Choice>;
  setChoices: Set<Record<string, Choice>>;
  applying: boolean;
  setApplying: Set<boolean>;
  note: string | null;
  setNote: Set<string | null>;

  link: LinkRead;
  readLink: (url: string) => Promise<void>;

  /** Take the one place for a running import. False when another has it. */
  claim: () => boolean;
  release: () => void;
  /** Note the run this tab is making, so a reload can tell that it stopped. */
  track: (runId: string) => void;
  /** The run being made now, or null. */
  runningId: string | null;
  /** Aborted when the app is left, such as on sign-out. */
  lifetime: () => AbortSignal;
  /** Clear the page cache after an import wrote something. */
  changed: () => void;
}

const Context = createContext<ImportRunner | null>(null);

export function useImportRunner(): ImportRunner {
  const runner = useContext(Context);
  if (runner === null) throw new Error('useImportRunner needs ImportRunnerProvider');
  return runner;
}

const TAB_KEY = 'beryl-import-run';
const noSubscribe = () => () => undefined;

/** The last run this tab started, kept over a reload. Null on the server. */
export function useTabRun(): string | null {
  return useSyncExternalStore(
    noSubscribe,
    () => {
      try {
        return sessionStorage.getItem(TAB_KEY);
      } catch {
        return null;
      }
    },
    () => null,
  );
}

function progressSign(
  paprika: PaprikaView,
  instagram: InstagramView,
  applying: boolean,
): string | null {
  if (instagram.kind === 'running') return `Importing: ${instagram.reached} of ${instagram.total}`;
  if (paprika.kind === 'running') {
    const { progress } = paprika;
    return progress.phase === 'importing'
      ? `Importing: ${progress.done} of ${progress.total}`
      : 'Importing';
  }
  return applying ? 'Importing' : null;
}

export function ImportRunnerProvider({ children }: Readonly<{ children: ReactNode }>) {
  const pathname = usePathname();
  const [paprika, setPaprika] = useState<PaprikaView>({ kind: 'idle', error: null });
  const [paprikaChoices, setPaprikaChoices] = useState<Record<string, Choice>>({});
  const [instagram, setInstagram] = useState<InstagramView>({
    kind: 'idle',
    error: null,
    names: [],
  });
  const [instagramStart, setInstagramStart] = useState(1);
  const [collection, setCollection] = useState('');
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [applying, setApplying] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [link, setLink] = useState<LinkRead>({ state: idleImportForm, pending: false });
  const [runningId, setRunningId] = useState<string | null>(null);
  const paprikaFile = useRef<PaprikaFile | null>(null);
  const paprikaAbort = useRef<AbortController | null>(null);
  const busy = useRef(false);
  const life = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    life.current = controller;
    const paprikaRun = paprikaAbort;
    return () => {
      controller.abort();
      paprikaRun.current?.abort();
    };
  }, []);

  // A link result is shown for one stay on Import. One that arrives while the
  // person is elsewhere waits for them.
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    if (lastPath === '/import' && !link.pending) {
      setLink({ state: idleImportForm, pending: false });
    }
  }

  const actions = useMemo(
    () => ({
      claim: () => {
        if (busy.current) return false;
        busy.current = true;
        return true;
      },
      release: () => {
        busy.current = false;
        setRunningId(null);
      },
      track: (runId: string) => {
        setRunningId(runId);
        try {
          sessionStorage.setItem(TAB_KEY, runId);
        } catch {
          // No storage: a reload waits for the run to go quiet instead.
        }
      },
      lifetime: () => (life.current ??= new AbortController()).signal,
      changed: () => {
        // Not awaited: Next drops the answer of an action the person navigates away from.
        void importChangedAction().catch(() => undefined);
      },
    }),
    [],
  );

  async function readLink(url: string): Promise<void> {
    if (link.pending) return;
    const attempt = link.state.status === 'ready' ? link.state.attempt : 0;
    setLink({ state: link.state, pending: true });
    let state: ImportFormState;
    try {
      state = await postStep<ImportFormState>({ op: 'link', url, attempt });
    } catch {
      state = {
        status: 'error',
        url,
        message: 'Something went wrong on our side. Try again.',
        noRecipe: false,
      };
    }
    setLink({ state, pending: false });
    // A failure may have added a To fix item.
    if (state.status === 'error') actions.changed();
  }

  const sign = pathname === '/import' ? null : progressSign(paprika, instagram, applying);

  return (
    <Context
      value={{
        paprika,
        setPaprika,
        paprikaChoices,
        setPaprikaChoices,
        paprikaFile,
        paprikaAbort,
        instagram,
        setInstagram,
        instagramStart,
        setInstagramStart,
        collection,
        setCollection,
        choices,
        setChoices,
        applying,
        setApplying,
        note,
        setNote,
        link,
        readLink,
        runningId,
        ...actions,
      }}
    >
      {sign !== null ? (
        <p className="import-sign">
          <Link href="/import">{sign}</Link>
        </p>
      ) : null}
      {children}
    </Context>
  );
}
