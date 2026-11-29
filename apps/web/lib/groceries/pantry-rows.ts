// The rows of the Pantry page (#436). Pure.

import {
  estimate,
  isStockExempt,
  STOCK_LEVELS,
  type StockCheck,
  type StockLasts,
  type StockLevel,
  type StockMode,
} from '@beryl/core';
import type { CatalogFacts } from './review-stock-input';

export interface PantryRow {
  id: string;
  name: string;
  /** The level to show: the estimate in smart mode, else the last answer. Null when none. */
  level: StockLevel | null;
  /** Cooking since the last answer lowered the level to low or out. */
  probablyLow: boolean;
  lasts: StockLasts;
}

const rank = (l: StockLevel | null): number =>
  l === null ? STOCK_LEVELS.length : STOCK_LEVELS.indexOf(l);

/** Out first, then low, some, plenty, then no answer. */
const order = (l: StockLevel | null): number =>
  l === null ? STOCK_LEVELS.length : STOCK_LEVELS.length - 1 - STOCK_LEVELS.indexOf(l);

/**
 * One row for each catalog item given, except salt, water, and ice. In smart
 * mode the level is the estimate; in the other modes it is the last answer, so
 * nothing burns down. The rows start with what is out, then low, some, plenty,
 * then items with no answer, and each group sorts by name.
 */
export function buildPantryRows(
  catalog: Readonly<Record<string, CatalogFacts | undefined>>,
  checks: Readonly<Record<string, StockCheck | undefined>>,
  uses: Readonly<Record<string, readonly number[] | undefined>>,
  mode: StockMode,
): PantryRow[] {
  const rows: PantryRow[] = [];
  for (const [id, facts] of Object.entries(catalog)) {
    if (!facts || isStockExempt(facts.name)) continue;
    const check = checks[id];
    const level =
      check === undefined
        ? null
        : mode === 'smart'
          ? estimate(check.level, uses[id] ?? [], facts.lasts)
          : check.level;
    const probablyLow =
      check !== undefined &&
      level !== null &&
      rank(level) > rank(check.level) &&
      (level === 'low' || level === 'out');
    rows.push({ id, name: facts.name, level, probablyLow, lasts: facts.lasts });
  }
  return rows.sort((a, b) => order(a.level) - order(b.level) || a.name.localeCompare(b.name));
}
