import { readFileSync } from 'node:fs';
import { hasSourceCategories, renderBlindSummary } from './blind';
import type { LineOutcome } from './evaluate';
import { CURATED_SETS, FIXTURE_SETS } from './fixtures';
import { renderReport, type CatalogFileEntry } from './report';

const args = process.argv.slice(2);
const flagValue = (name: string): string | undefined => {
  const at = args.indexOf(`--${name}`);
  return at === -1 ? undefined : args[at + 1];
};

const only = flagValue('set')?.split(',');
const failuresFor = flagValue('failures');
const unblind = args.includes('--unblind');
const catalogPath = flagValue('catalog');

// A JSON file of { name, aliases } entries. `pnpm --filter @beryl/core catalog:json <path>`
// writes one from the starter catalog migration.
function readCatalog(path: string): CatalogFileEntry[] {
  const data: unknown = JSON.parse(readFileSync(path, 'utf8'));
  const valid =
    Array.isArray(data) &&
    data.every(
      (e: unknown) =>
        typeof e === 'object' &&
        e !== null &&
        typeof (e as CatalogFileEntry).name === 'string' &&
        Array.isArray((e as CatalogFileEntry).aliases),
    );
  if (!valid) throw new Error(`${path} must be a JSON array of { name, aliases } entries`);
  return data as CatalogFileEntry[];
}
if (args.includes('--catalog') && !catalogPath) {
  console.error('--catalog needs a path to a JSON file');
  process.exit(1);
}

const unknown = (only ?? []).filter((name) => !FIXTURE_SETS.some((s) => s.name === name));
if (unknown.length > 0) {
  console.error(
    `unknown set ${unknown.join(', ')}. Try: ${FIXTURE_SETS.map((s) => s.name).join(', ')}`,
  );
  process.exit(1);
}

// Generated sets (from app corrections) run only when named with --set.
const sets = only ? FIXTURE_SETS.filter((s) => only.includes(s.name)) : CURATED_SETS;
const report = renderReport(sets, catalogPath ? readCatalog(catalogPath) : undefined);
console.log(report.text);
console.log('* Note is informational. Notes are compared as sets of words.');

for (const result of report.sets) {
  if (result.set.blind && hasSourceCategories(result.outcomes)) {
    console.log(`\n${renderBlindSummary(result)}`);
  }
}

function describe({ fixture, parsed, reasons }: LineOutcome): string {
  const want = `${JSON.stringify(fixture.quantity)} | ${fixture.unit} | ${fixture.item}`;
  const quantity =
    parsed.quantityMax === null ? parsed.quantity : [parsed.quantity, parsed.quantityMax];
  const got = `${JSON.stringify(quantity)} | ${parsed.unit} | ${parsed.item}`;
  const flag = reasons.length ? `FLAGGED[${reasons.join(',')}]` : 'unflagged';
  return `  ${fixture.id} ${JSON.stringify(fixture.raw)}\n      want ${want}\n      got  ${got}  ${flag}`;
}

if (failuresFor) {
  const target = report.sets.find((r) => r.set.name === failuresFor);
  if (!target) {
    console.error(`set "${failuresFor}" was not run`);
    process.exit(1);
  }
  if (target.set.blind && !(unblind && target.set.unblindable)) {
    // A blind set stays blind: reading its failures would turn it into a design set.
    const hint = target.set.unblindable
      ? ' Add --unblind to print them. That ends its blind status.'
      : '';
    console.error(`"${failuresFor}" is a blind set. Its failures are not printed.${hint}`);
    process.exit(1);
  }
  if (target.set.blind) {
    console.log(
      `\nWARNING: "${failuresFor}" is no longer blind once you read these failures. ` +
        'Set blind to false in fixtures.ts, move it to the design sets in the docs, ' +
        'and write a new blind set for the next round.',
    );
  }
  const groups = new Map<string, string[]>();
  for (const o of target.outcomes.filter((x) => !x.result.line)) {
    groups.set(o.fixture.shape, [...(groups.get(o.fixture.shape) ?? []), describe(o)]);
  }
  console.log(`\nFailures in ${failuresFor}`);
  for (const [shape, lines] of [...groups].sort((a, b) => b[1].length - a[1].length)) {
    console.log(`\n[${shape}] ${lines.length}\n${lines.join('\n')}`);
  }
}
