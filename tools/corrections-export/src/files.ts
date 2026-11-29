import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import type { Fixture } from '@beryl/core/src/ingredients/eval/fixtures';
import type { UnlabelledLine } from './label';
import type { Generated, SynonymCandidate } from './merge';

/**
 * Every file the tool writes. They all sit in one folder, the fixture
 * folder of @beryl/core. No name comes from row data.
 */
export const FILES = {
  tune: 'corrections-tune.json',
  blind: 'corrections-blind.json',
  unlabelled: 'corrections-unlabelled.json',
  synonyms: 'corrections-synonyms.json',
  state: 'corrections-state.json',
  hashes: 'generated-blind-hashes.json',
  report: 'corrections-report.md',
} as const;

export type FileName = (typeof FILES)[keyof typeof FILES];

/** Only a date and counts. */
export interface ExportState {
  newestExported: string | null;
  /** The newest day shared import fixes were read up to. Null reads them all. */
  newestFeedback: string | null;
  lines: {
    'corrections-tune': number;
    'corrections-blind': number;
    'corrections-unlabelled': number;
  };
  synonymCandidates: number;
}

const ALLOWED: ReadonlySet<string> = new Set(Object.values(FILES));

/** A path in the folder, for one of the known names. Anything else throws. */
export function pathIn(dir: string, name: FileName): string {
  const root = resolve(dir);
  const path = resolve(root, name);
  if (!ALLOWED.has(name) || !path.startsWith(root + sep)) {
    throw new Error('refusing to write outside the fixture folder');
  }
  return path;
}

/** Fixed JSON form: two-space indent and a final newline. Prettier never touches it. */
export const toJson = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

export const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

function readList<T>(dir: string, name: FileName): T[] {
  const path = pathIn(dir, name);
  if (!existsSync(path)) return [];
  const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(value)) throw new Error(`${name} is not a list`);
  return value as T[];
}

export function readGenerated(dir: string): Generated {
  return {
    tune: readList<Fixture>(dir, FILES.tune),
    blind: readList<Fixture>(dir, FILES.blind),
    unlabelled: readList<UnlabelledLine>(dir, FILES.unlabelled),
  };
}

export function readState(dir: string): ExportState {
  const path = pathIn(dir, FILES.state);
  const empty: ExportState = {
    newestExported: null,
    newestFeedback: null,
    lines: { 'corrections-tune': 0, 'corrections-blind': 0, 'corrections-unlabelled': 0 },
    synonymCandidates: 0,
  };
  if (!existsSync(path)) return empty;
  const state = JSON.parse(readFileSync(path, 'utf8')) as ExportState;
  if (state.newestExported !== null && !/^\d{4}-\d{2}-\d{2}$/.test(state.newestExported)) {
    throw new Error('the state file holds a bad date');
  }
  // A state file from before shared fixes has no such date.
  const newestFeedback = state.newestFeedback ?? null;
  if (newestFeedback !== null && !/^\d{4}-\d{2}-\d{2}$/.test(newestFeedback)) {
    throw new Error('the state file holds a bad date');
  }
  return { ...state, newestFeedback };
}

/** The file contents for one export, keyed by name. The report is added later. */
export function renderFiles(
  generated: Generated,
  synonyms: readonly SynonymCandidate[],
  state: ExportState,
): Map<FileName, string> {
  const blind = toJson(generated.blind);
  return new Map<FileName, string>([
    [FILES.tune, toJson(generated.tune)],
    [FILES.blind, blind],
    [FILES.unlabelled, toJson(generated.unlabelled)],
    [FILES.synonyms, toJson(synonyms)],
    [FILES.state, toJson(state)],
    [FILES.hashes, toJson({ 'corrections-blind': sha256(blind) })],
  ]);
}

/** True when any file would change. */
export function differs(dir: string, files: ReadonlyMap<FileName, string>): boolean {
  for (const [name, content] of files) {
    const path = pathIn(dir, name);
    if (!existsSync(path) || readFileSync(path, 'utf8') !== content) return true;
  }
  return false;
}

export function writeFiles(dir: string, files: ReadonlyMap<FileName, string>): void {
  for (const [name, content] of files) writeFileSync(pathIn(dir, name), content, 'utf8');
}
