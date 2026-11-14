import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { flagReasons, type FlagReason } from "./flag.js";
import { itemKey, quantityEqual, score, type FieldResult } from "./score.js";
import { unitKey } from "./units.js";
import { emptyParsed, type Fixture, type Parsed } from "./types.js";
import type { Candidate } from "./adapters.js";

export type FixtureSet = "dev" | "holdout";

export function loadFixtures(set: FixtureSet): Fixture[] {
  const url = new URL(`../fixtures/${set}.json`, import.meta.url);
  return JSON.parse(readFileSync(fileURLToPath(url), "utf8")) as Fixture[];
}

export interface LineOutcome {
  fixture: Fixture;
  parsed: Parsed;
  result: FieldResult;
  flags: FlagReason[];
  threw: boolean;
}

export interface CandidateReport {
  candidate: Candidate;
  outcomes: LineOutcome[];
  millis: number;
}

export async function runCandidate(candidate: Candidate, fixtures: Fixture[]): Promise<CandidateReport> {
  const outcomes: LineOutcome[] = [];
  const start = performance.now();
  for (const fixture of fixtures) {
    let parsed = emptyParsed();
    let threw = false;
    try {
      parsed = await candidate.parse(fixture.raw);
    } catch {
      threw = true; // A parser that throws counts as a wrong parse that must be flagged.
    }
    outcomes.push({ fixture, parsed, result: score(fixture, parsed), flags: threw ? ["no-item"] : flagReasons(fixture.raw, parsed), threw });
  }
  return { candidate, outcomes, millis: performance.now() - start };
}

const count = (outcomes: LineOutcome[], pick: (o: LineOutcome) => boolean) => outcomes.filter(pick).length;

export interface Accuracy {
  total: number;
  quantity: number;
  unit: number;
  item: number;
  line: number;
  lineWithNote: number;
  lineLenient: number;
  lineNoHeaders: number;
  noHeaders: number;
  note: number;
  threw: number;
}

export function accuracy(outcomes: LineOutcome[]): Accuracy {
  return {
    total: outcomes.length,
    quantity: count(outcomes, (o) => o.result.quantity),
    unit: count(outcomes, (o) => o.result.unit),
    item: count(outcomes, (o) => o.result.item),
    line: count(outcomes, (o) => o.result.line),
    lineWithNote: count(outcomes, (o) => o.result.lineWithNote),
    lineLenient: count(outcomes, (o) => o.result.lineLenient),
    lineNoHeaders: count(outcomes, (o) => o.fixture.shape !== "header" && o.result.line),
    noHeaders: count(outcomes, (o) => o.fixture.shape !== "header"),
    note: count(outcomes, (o) => o.result.note),
    threw: count(outcomes, (o) => o.threw),
  };
}

export interface FlagStats {
  total: number;
  flagged: number;
  wrong: number;
  /** Wrong and flagged. */
  caught: number;
  /** Wrong and not flagged. These reach the user unnoticed. */
  slipped: number;
  /** Right but flagged. Costs review time only. */
  falseAlarms: number;
  /** Lines that pass without review, and how many of those are right. */
  autoAccepted: number;
  autoAcceptedRight: number;
}

export function flagStats(outcomes: LineOutcome[]): FlagStats {
  const flagged = (o: LineOutcome) => o.flags.length > 0;
  const wrong = (o: LineOutcome) => !o.result.line;
  return {
    total: outcomes.length,
    flagged: count(outcomes, flagged),
    wrong: count(outcomes, wrong),
    caught: count(outcomes, (o) => wrong(o) && flagged(o)),
    slipped: count(outcomes, (o) => wrong(o) && !flagged(o)),
    falseAlarms: count(outcomes, (o) => !wrong(o) && flagged(o)),
    autoAccepted: count(outcomes, (o) => !flagged(o)),
    autoAcceptedRight: count(outcomes, (o) => !flagged(o) && !wrong(o)),
  };
}

export function byShape(outcomes: LineOutcome[]): Map<string, { total: number; right: number }> {
  const map = new Map<string, { total: number; right: number }>();
  for (const o of outcomes) {
    const entry = map.get(o.fixture.shape) ?? { total: 0, right: 0 };
    entry.total += 1;
    if (o.result.line) entry.right += 1;
    map.set(o.fixture.shape, entry);
  }
  return map;
}

const sameItem = (a: string | null, b: string | null): boolean => {
  const ka = itemKey(a?.split(/[,(]/)[0] ?? null);
  const kb = itemKey(b?.split(/[,(]/)[0] ?? null);
  return ka !== null && kb !== null && (ka === kb || ka.endsWith(` ${kb}`) || kb.endsWith(` ${ka}`));
};

/**
 * Optional extra signal: also flag a line when a second parser disagrees on quantity, unit or item.
 * The result describes the primary parser's output, flagged by the rule or by disagreement.
 */
export function secondOpinion(primary: CandidateReport, second: CandidateReport): FlagStats {
  const outcomes = primary.outcomes.map((o, i) => {
    const other = second.outcomes[i]!.parsed;
    const agrees = quantityEqual(o.parsed.quantity, other.quantity) && unitKey(o.parsed.unit) === unitKey(other.unit) && sameItem(o.parsed.item, other.item) && o.parsed.header === other.header;
    return agrees || o.parsed.header ? o : { ...o, flags: [...o.flags, "disagreement" as const] };
  });
  return flagStats(outcomes);
}
