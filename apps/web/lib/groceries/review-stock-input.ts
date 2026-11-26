// Check and shape the stock answers of the review step (#376). Pure.

import type { StockCheck, StockState } from '@beryl/core';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One answer: "Have it" (true) or "Need it" (false) for a catalog ingredient. */
export interface StockAnswerInput {
  canonicalIngredientId: string;
  have: boolean;
}

export type ParsedStockAnswer =
  { ok: true; value: StockAnswerInput } | { ok: false; message: string };

/** Check what the review page sends when a person answers. Anything odd is refused. */
export function parseStockAnswer(raw: unknown): ParsedStockAnswer {
  const bad = {
    ok: false,
    message: 'That answer is not valid. Reload the page and try again.',
  } as const;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return bad;
  const { canonicalIngredientId: id, have } = raw as Record<string, unknown>;
  if (typeof id !== 'string' || !UUID.test(id)) return bad;
  if (typeof have !== 'boolean') return bad;
  return { ok: true, value: { canonicalIngredientId: id.toLowerCase(), have } };
}

export interface StockRow {
  canonical_ingredient_id: string;
  have: boolean;
  checked_at: string;
}

/** The newest answer for each ingredient. Rows may come in any order. */
export function latestChecks(rows: readonly StockRow[]): Record<string, StockCheck> {
  const out: Record<string, StockCheck> = Object.create(null);
  const newest = new Map<string, number>();
  for (const row of rows) {
    const at = Date.parse(row.checked_at);
    if (Number.isNaN(at)) continue;
    if (at > (newest.get(row.canonical_ingredient_id) ?? -Infinity)) {
      newest.set(row.canonical_ingredient_id, at);
      out[row.canonical_ingredient_id] = { have: row.have, checkedAt: row.checked_at };
    }
  }
  return out;
}

/** "Have it, checked 3 days ago." for an answer that is kept. Null when the page asks. */
export function stockNote(state: StockState, ago: (daysAgo: number) => string): string | null {
  if (state.status === 'ask') return null;
  return `${state.have ? 'Have it' : 'Need it'}, ${ago(state.daysAgo)}.`;
}

/**
 * The tick a group starts with, given a kept answer: "Have it" is unticked
 * (nothing to buy) and "Need it" is ticked. No kept answer leaves the group's
 * own default.
 */
export function stockTick(state: StockState): boolean | undefined {
  return state.status === 'answered' ? !state.have : undefined;
}
