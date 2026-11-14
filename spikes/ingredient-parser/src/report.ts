import { CANDIDATES } from "./adapters.js";
import { accuracy, byShape, flagStats, loadFixtures, runCandidate, secondOpinion, type CandidateReport, type FixtureSet } from "./evaluate.js";

const pct = (n: number, d: number) => `${((100 * n) / d).toFixed(1)}%`;

/** Half-width of the 95% Wilson interval, in percentage points. */
function wilsonHalfWidth(right: number, total: number): string {
  const z = 1.96;
  const p = right / total;
  const half = (z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total))) / (1 + (z * z) / total);
  return `±${(100 * half).toFixed(1)}`;
}

/** Renders a markdown table. The first column is left-aligned, the rest right-aligned. */
export function formatTable(headers: string[], rows: string[][]): string {
  const widths = headers.map((h, c) => Math.max(h.length, ...rows.map((r) => (r[c] ?? "").length)));
  const fmt = (cells: string[]) => `| ${cells.map((cell, c) => (c === 0 ? cell.padEnd(widths[c] as number) : cell.padStart(widths[c] as number))).join(" | ")} |`;
  const divider = `| ${widths.map((w, c) => (c === 0 ? "-".repeat(w) : `${"-".repeat(w - 1)}:`)).join(" | ")} |`;
  return [fmt(headers), divider, ...rows.map(fmt)].join("\n");
}

export interface Report {
  /** Every markdown table in the output, in order. The spike document must contain each one verbatim. */
  tables: string[];
  text: string;
  reports: CandidateReport[][];
}

export async function renderReport(sets: FixtureSet[]): Promise<Report> {
  const tables: string[] = [];
  const out: string[] = [];
  const reports: CandidateReport[][] = [];
  const add = (table: string) => { tables.push(table); out.push(`${table}\n`); };

  for (const set of sets) {
    const fixtures = loadFixtures(set);
    const setReports: CandidateReport[] = [];
    for (const candidate of CANDIDATES) setReports.push(await runCandidate(candidate, fixtures));
    reports.push(setReports);

    out.push(`## Set: ${set} (${fixtures.length} lines)\n`);
    out.push("Accuracy (exact match; line = quantity, unit and item all right)\n");
    add(formatTable(
      ["Candidate", "Quantity", "Unit", "Item", "Line", "Line 95% CI", "Line (no headers)", "Line (lenient item)", "Note*", "Throws"],
      setReports.map((r) => {
        const a = accuracy(r.outcomes);
        return [r.candidate.label, pct(a.quantity, a.total), pct(a.unit, a.total), pct(a.item, a.total), pct(a.line, a.total), wilsonHalfWidth(a.line, a.total), pct(a.lineNoHeaders, a.noHeaders), pct(a.lineLenient, a.total), pct(a.note, a.total), String(a.threw)];
      }),
    ));

    out.push("Flagging rule (flag = needs review; wrong = line not fully right)\n");
    const rows = setReports.map((r) => {
      const f = flagStats(r.outcomes);
      return [r.candidate.label, `${f.flagged} (${pct(f.flagged, f.total)})`, String(f.wrong), String(f.caught), String(f.slipped), String(f.falseAlarms), pct(f.autoAcceptedRight, f.autoAccepted)];
    });
    const so = secondOpinion(setReports.find((r) => r.candidate.id === "hand")!, setReports.find((r) => r.candidate.id === "ts")!);
    rows.push(["hand-rolled + disagrees with ts", `${so.flagged} (${pct(so.flagged, so.total)})`, String(so.wrong), String(so.caught), String(so.slipped), String(so.falseAlarms), pct(so.autoAcceptedRight, so.autoAccepted)]);
    add(formatTable(["Candidate", "Flagged", "Wrong", "Caught", "Slipped", "False alarms", "Auto-accepted right"], rows));
  }

  if (sets.length > 1) {
    out.push("## Line accuracy by shape, dev + holdout combined (right/total)\n");
    const combined = CANDIDATES.map((_, c) => reports.flatMap((setReports) => setReports[c]!.outcomes));
    const shapes = [...byShape(combined[0]!).entries()].sort((a, b) => b[1].total - a[1].total).map(([shape]) => shape);
    add(formatTable(
      ["Shape", ...CANDIDATES.map((c) => c.id)],
      shapes.map((shape) => [shape, ...combined.map((outcomes) => { const s = byShape(outcomes).get(shape)!; return `${s.right}/${s.total}`; })]),
    ));
  }
  // Per-reason view of the hand-rolled parser, over every set that was run.
  const handOutcomes = reports.flatMap((setReports) => setReports.find((r) => r.candidate.id === "hand")!.outcomes);
  const reasons = [...new Set(handOutcomes.flatMap((o) => o.flags))].sort();
  out.push("## Flag reasons for the hand-rolled parser (all sets run)\n");
  add(formatTable(
    ["Reason", "Lines flagged", "Parse wrong", "Parse right"],
    reasons.map((reason) => {
      const hits = handOutcomes.filter((o) => o.flags.includes(reason));
      const wrong = hits.filter((o) => !o.result.line).length;
      return [reason, String(hits.length), String(wrong), String(hits.length - wrong)];
    }),
  ));
  return { tables, text: out.join("\n"), reports };
}
