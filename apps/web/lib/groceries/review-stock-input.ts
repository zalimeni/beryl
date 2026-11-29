// Check and shape the stock answers of the review step, the Pantry page, and
// the recipe page (#376, #436). Pure.

import {
  isStockExempt,
  isStockLasts,
  isStockLevel,
  STOCK_LEVEL_LABELS,
  stockView,
  type StockInputs,
  uses,
  type StockCheck,
  type StockLasts,
  type StockLevel,
  type StockView,
} from '@beryl/core';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BAD = 'That answer is not valid. Reload the page and try again.';

/** One answer: a level for a catalog ingredient. */
export interface StockAnswerInput {
  canonicalIngredientId: string;
  level: StockLevel;
}

export type ParsedStockAnswer =
  { ok: true; value: StockAnswerInput } | { ok: false; message: string };

function idOf(raw: unknown): { id: string; rest: Record<string, unknown> } | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const rest = raw as Record<string, unknown>;
  const id = rest.canonicalIngredientId;
  if (typeof id !== 'string' || !UUID.test(id)) return null;
  return { id: id.toLowerCase(), rest };
}

/** Check what a page sends when a person sets a level. Anything odd is refused. */
export function parseStockAnswer(raw: unknown): ParsedStockAnswer {
  const parsed = idOf(raw);
  if (!parsed || !isStockLevel(parsed.rest.level)) return { ok: false, message: BAD };
  return { ok: true, value: { canonicalIngredientId: parsed.id, level: parsed.rest.level } };
}

/** One "lasts" setting for a catalog ingredient. */
export interface StockLastsInput {
  canonicalIngredientId: string;
  lasts: StockLasts;
}

export type ParsedStockLasts =
  { ok: true; value: StockLastsInput } | { ok: false; message: string };

export function parseStockLasts(raw: unknown): ParsedStockLasts {
  const parsed = idOf(raw);
  if (!parsed || !isStockLasts(parsed.rest.lasts)) return { ok: false, message: BAD };
  return { ok: true, value: { canonicalIngredientId: parsed.id, lasts: parsed.rest.lasts } };
}

export interface StockRow {
  canonical_ingredient_id: string;
  level: StockLevel;
  checked_at: string;
}

/** The newest answer for each ingredient. Rows may come in any order. */
export function latestChecks(rows: readonly StockRow[]): Record<string, StockCheck> {
  // Built with `Object.fromEntries`, so the result is a plain object that can
  // cross to a client component, and a "__proto__" key is only a key.
  const found = new Map<string, StockCheck>();
  const newest = new Map<string, number>();
  for (const row of rows) {
    const at = Date.parse(row.checked_at);
    if (Number.isNaN(at)) continue;
    if (at > (newest.get(row.canonical_ingredient_id) ?? -Infinity)) {
      newest.set(row.canonical_ingredient_id, at);
      found.set(row.canonical_ingredient_id, { level: row.level, checkedAt: row.checked_at });
    }
  }
  return Object.fromEntries(found);
}

/** A cooked meal: when it was logged, which recipe, and the batch (1 when not planned). */
export interface CookRow {
  createdAt: string;
  recipeId: string;
  batch: number;
}

/** A recipe line that names a catalog ingredient. */
export interface CookLine {
  recipeId: string;
  canonicalIngredientId: string;
  quantity: number | null;
  quantityMax: number | null;
  unit: string | null;
  /** The line's own kind, if the recipe sets one. */
  lineBuyAs: 'pantry' | 'whole' | 'measured' | null;
}

export interface CatalogFacts {
  name: string;
  buyAs: 'pantry' | 'whole' | 'measured' | null;
  lasts: StockLasts;
}

/**
 * The uses of each cook since each ingredient's newest answer. A cook counts
 * when it was logged after the answer. A recipe that has the ingredient on
 * two lines counts once, at the larger of the two.
 */
export function usesSince(
  checks: Readonly<Record<string, StockCheck | undefined>>,
  cooks: readonly CookRow[],
  lines: readonly CookLine[],
  catalog: Readonly<Record<string, CatalogFacts | undefined>>,
): Record<string, number[]> {
  // A plain object: it crosses to a client component.
  const out = new Map<string, number[]>();
  for (const [id, check] of Object.entries(checks)) {
    const facts = catalog[id];
    if (!check || !facts) continue;
    const since = new Date(check.checkedAt).getTime();
    if (Number.isNaN(since)) continue;
    const mine = lines.filter((l) => l.canonicalIngredientId === id);
    const list: number[] = [];
    for (const cook of cooks) {
      if (Date.parse(cook.createdAt) <= since) continue;
      const here = mine.filter((l) => l.recipeId === cook.recipeId);
      if (here.length === 0) continue;
      const perLine = here.map((l) =>
        uses(
          {
            quantity: l.quantity,
            quantityMax: l.quantityMax,
            unit: l.unit,
            buyAs: l.lineBuyAs ?? facts.buyAs,
          },
          cook.batch,
          facts.lasts,
          facts.name,
        ),
      );
      const best = Math.max(...perLine);
      if (best > 0) list.push(best);
    }
    out.set(id, list);
  }
  return Object.fromEntries(out);
}

const NOTE_LABEL: Record<StockLevel, string> = {
  ...STOCK_LEVEL_LABELS,
  out: 'Out',
};

/** "Some, checked 3 days ago." for a kept answer; "Probably running low." after cooks. Null when the page asks. */
export function stockNote(view: StockView, ago: (daysAgo: number) => string): string | null {
  if (view.probablyLow) return view.level === 'out' ? 'Probably out.' : 'Probably running low.';
  if (view.state.status === 'ask') return null;
  return `${NOTE_LABEL[view.state.level]}, ${ago(view.state.daysAgo)}.`;
}

/**
 * The marker for a pantry ingredient line on the recipe page: the estimated
 * level (null when no answer is kept). Null when the line is not a pantry
 * item, when the item is exempt (salt, water, ice), or when the household
 * never asks.
 */
export function stockLevelFor(
  ingredientId: string,
  lineBuyAs: 'pantry' | 'whole' | 'measured' | null,
  stock: StockInputs & { catalog: Readonly<Record<string, CatalogFacts | undefined>> },
  now: Date,
): { name: string; level: StockLevel | null } | null {
  const facts = stock.catalog[ingredientId];
  if (!facts || isStockExempt(facts.name) || stock.mode === 'never') return null;
  if ((lineBuyAs ?? facts.buyAs) !== 'pantry') return null;
  const view = stockView({ name: facts.name, buyAs: 'pantry' }, ingredientId, stock, now);
  const shown = stock.mode === 'always' ? (stock.checks[ingredientId]?.level ?? null) : view.level;
  return { name: facts.name, level: shown };
}
