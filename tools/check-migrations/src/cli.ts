import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { checkMigrations, type MigrationSet } from './check';

const DIR = 'supabase/migrations';

// pnpm runs scripts from the package folder. Paths below are relative to the repo root.
process.chdir(execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim());

function git(args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf8' });
}

/** Lists `.sql` files at a ref with their blob ids. */
function listAtRef(ref: string): MigrationSet {
  const out: Record<string, string> = {};
  for (const line of git(['ls-tree', ref, `${DIR}/`]).split('\n')) {
    const match = /^\d+ blob ([0-9a-f]+)\t(.+)$/.exec(line);
    const name = match?.[2]?.slice(DIR.length + 1);
    if (match && name?.endsWith('.sql')) out[name] = match[1]!;
  }
  return out;
}

/** Lists `.sql` files in the working tree with the blob ids git would give them. */
function listWorkingTree(): MigrationSet {
  const out: Record<string, string> = {};
  for (const name of readdirSync(DIR)) {
    if (name.endsWith('.sql')) out[name] = git(['hash-object', `${DIR}/${name}`]).trim();
  }
  return out;
}

const baseRef = process.argv[2] ?? 'origin/main';
const base = listAtRef(baseRef);
const problems = checkMigrations(base, listWorkingTree(), new Date());

if (problems.length > 0) {
  for (const problem of problems) console.error(`error: ${problem}`);
  console.error(`Checked ${DIR} against ${baseRef}. See supabase/README.md.`);
  process.exit(1);
}
console.log(`Migrations OK against ${baseRef} (${Object.keys(base).length} on base).`);
