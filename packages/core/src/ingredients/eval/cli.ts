import type { LineOutcome } from './evaluate';
import { FIXTURE_SETS } from './fixtures';
import { renderReport } from './report';

const args = process.argv.slice(2);
const flagValue = (name: string): string | undefined => {
  const at = args.indexOf(`--${name}`);
  return at === -1 ? undefined : args[at + 1];
};

const only = flagValue('set')?.split(',');
const failuresFor = flagValue('failures');

const unknown = (only ?? []).filter((name) => !FIXTURE_SETS.some((s) => s.name === name));
if (unknown.length > 0) {
  console.error(
    `unknown set ${unknown.join(', ')}. Try: ${FIXTURE_SETS.map((s) => s.name).join(', ')}`,
  );
  process.exit(1);
}

const sets = only ? FIXTURE_SETS.filter((s) => only.includes(s.name)) : FIXTURE_SETS;
const report = renderReport(sets);
console.log(report.text);
console.log('* Note is informational. Notes are compared as sets of words.');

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
  if (target.set.blind) {
    // A blind set stays blind: reading its failures would turn it into a design set.
    console.error(`"${failuresFor}" is a blind set. Its failures are not printed.`);
    process.exit(1);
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
