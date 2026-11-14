import { CANDIDATES } from "./adapters.js";
import type { CandidateReport, FixtureSet } from "./evaluate.js";
import { renderReport } from "./report.js";

const args = process.argv.slice(2);
const flagValue = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? undefined : args[i + 1];
};

const only = flagValue("set") as FixtureSet | undefined;
const failuresFor = flagValue("failures");

function printFailures(report: CandidateReport): void {
  const groups = new Map<string, string[]>();
  for (const o of report.outcomes) {
    if (o.result.line) continue;
    const { fixture, parsed } = o;
    const want = `${JSON.stringify(fixture.quantity)} | ${fixture.unit} | ${fixture.item}`;
    const got = `${JSON.stringify(parsed.quantity)} | ${parsed.unit} | ${parsed.item}${parsed.header ? " (header)" : ""}`;
    const flag = o.flags.length ? `FLAGGED[${o.flags.join(",")}]` : "unflagged";
    const list = groups.get(fixture.shape) ?? [];
    list.push(`  ${fixture.id} ${JSON.stringify(fixture.raw)}\n      want ${want}\n      got  ${got}  ${flag}`);
    groups.set(fixture.shape, list);
  }
  console.log(`Failures for ${report.candidate.label}`);
  for (const [shape, lines] of [...groups].sort((a, b) => b[1].length - a[1].length)) {
    console.log(`\n[${shape}] ${lines.length}`);
    console.log(lines.join("\n"));
  }
}

const { text, reports } = await renderReport(only ? [only] : ["dev", "holdout"]);
console.log(text);
console.log("Line (no headers) drops section-header lines. Line (lenient item) accepts \"large onion\" for \"onion\".");
console.log("* Note is informational. Libraries split notes differently, and notes are compared as word sets.");

if (failuresFor) {
  const index = CANDIDATES.findIndex((c) => c.id === failuresFor);
  if (index === -1) console.error(`unknown candidate "${failuresFor}". Try: ${CANDIDATES.map((c) => c.id).join(", ")}`);
  else for (const setReports of reports) printFailures(setReports[index]!);
}
