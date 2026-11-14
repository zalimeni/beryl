import { describe, expect, it } from "vitest";
import { accuracy, flagStats, loadFixtures, runCandidate, type LineOutcome } from "./evaluate.js";
import { parseHandRolled } from "./handrolled.js";
import type { Fixture } from "./types.js";

const outcome = (line: boolean, flagged: boolean): LineOutcome => ({
  fixture: { id: "x", raw: "x", quantity: null, unit: null, item: "x", note: null, shape: "int" } satisfies Fixture,
  parsed: { quantity: null, unit: null, item: "x", note: null, header: false },
  result: { quantity: line, unit: line, item: line, note: line, line, lineWithNote: line, lineLenient: line },
  flags: flagged ? ["no-item"] : [],
  threw: false,
});

describe("flagStats", () => {
  it("splits wrong and right lines by flag", () => {
    const stats = flagStats([outcome(true, false), outcome(true, true), outcome(false, true), outcome(false, false), outcome(false, false)]);
    expect(stats).toEqual({ total: 5, flagged: 2, wrong: 3, caught: 1, slipped: 2, falseAlarms: 1, autoAccepted: 3, autoAcceptedRight: 1 });
  });
});

describe("runCandidate", () => {
  it("counts a parser that throws as a wrong, flagged line", async () => {
    const fixtures = loadFixtures("dev").slice(0, 2);
    const report = await runCandidate({ id: "boom", label: "boom", parse: () => { throw new Error("boom"); } }, fixtures);
    expect(accuracy(report.outcomes)).toMatchObject({ threw: 2, line: 0 });
    expect(flagStats(report.outcomes).slipped).toBe(0);
  });
});

describe("hand-rolled parser on the fixture sets", () => {
  // These pins keep the spike document honest. If a number moves, rerun `pnpm eval` and update the document.
  it("design set (dev): 223 of 228 lines right", async () => {
    const report = await runCandidate({ id: "hand", label: "hand", parse: parseHandRolled }, loadFixtures("dev"));
    expect(accuracy(report.outcomes).line).toBe(223);
  });

  it("blind set (holdout): 66 of 78 lines right", async () => {
    const report = await runCandidate({ id: "hand", label: "hand", parse: parseHandRolled }, loadFixtures("holdout"));
    expect(accuracy(report.outcomes).line).toBe(66);
  });
});
