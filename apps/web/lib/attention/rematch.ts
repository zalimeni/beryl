// Match stored ingredient lines to the catalog again. Pure.
//
// The save path matches a line once, when the recipe is saved. This reads the
// stored text again with the same parser and matcher (`matchLineItem`), so a
// catalog that grew since then, and lines saved before the `item` column
// existed, are caught up. It never changes an amount or a unit, and it never
// touches a line a person fixed.

import {
  componentParts,
  matchLineItem,
  NO_PARTS,
  parseIngredientLine,
  toRecipeIngredientRows,
  type CatalogIndex,
  type ComponentParts,
} from '@beryl/core';
import { countPhrase } from './plural';

/** How many lines one request reads. Keeps a big collection from timing out. */
export const REMATCH_BATCH = 100;

/** The columns of a stored line that the rematch reads. */
export interface StoredLine {
  id: string;
  recipe_id?: string;
  section?: string | null;
  original_text: string;
  item: string | null;
  flag_only_unmatched: boolean;
  needs_review: boolean;
}

/** The parts of a recipe that a line may refer to, from the section headings of its lines. */
export const partsOf = (sections: readonly (string | null)[]): ComponentParts =>
  componentParts({ sectionNames: sections });

/** What to write to one line. Only these columns are ever written. */
export interface LineUpdate {
  item: string | null;
  canonical_ingredient_id: string | null;
  flag_only_unmatched: boolean;
  needs_review: boolean;
}

/**
 * The update for one unmatched, unfixed line, or null when nothing changes.
 *
 * - `item` and `flag_only_unmatched` come from a fresh parse, so a line
 *   saved before part A gets its wording and can join "New ingredients".
 * - A match sets the ingredient. The flag is cleared only when the line was
 *   flagged, the fresh reading has no reason left, and nobody reported the
 *   line wrong. A line is never newly flagged here.
 * - `parts` are the recipe's section headings. A line that names one ("all of
 *   the sauce") is made in the recipe, so an old `unmatched-item` flag on it
 *   is cleared by the same rule.
 */
export function planRematch(
  line: StoredLine,
  index: CatalogIndex,
  reportedWrong: boolean,
  parts: ComponentParts = NO_PARTS,
): LineUpdate | null {
  const parsed = parseIngredientLine(line.original_text);
  if (parsed.isSectionHeader) return null;
  const match =
    parsed.item === null
      ? { id: null, method: 'none' as const }
      : matchLineItem(parsed.item, index);
  const [row] = toRecipeIngredientRows(
    [{ ...parsed, section: line.section ?? null }],
    [match],
    parts,
  );
  if (row === undefined) return null;

  const update: LineUpdate = {
    item: row.item,
    canonical_ingredient_id: row.canonical_ingredient_id,
    flag_only_unmatched: row.flag_only_unmatched,
    // An unmatched line only loses its flag when it is a component: any other
    // unmatched line is flagged afresh as `unmatched-item`.
    needs_review: line.needs_review && (row.needs_review || reportedWrong),
  };
  const same =
    update.item === line.item &&
    update.canonical_ingredient_id === null &&
    update.flag_only_unmatched === line.flag_only_unmatched &&
    update.needs_review === line.needs_review;
  return same ? null : update;
}

/** True when this update gave the line an ingredient. */
export function isMatch(update: LineUpdate): boolean {
  return update.canonical_ingredient_id !== null;
}

/** What one request did. */
export interface RematchTotals {
  /** Lines read. */
  read: number;
  /** Lines that got an ingredient. */
  matched: number;
  /** Lines left to read after this batch. */
  remaining: number;
}

/** The sentence shown after a press. Plain words. */
export function rematchMessage({ read, matched, remaining }: RematchTotals): string {
  if (read === 0) return 'No unmatched lines to look at.';
  const head = `Matched ${countPhrase(matched, 'line')} out of ${countPhrase(read, 'line')} checked.`;
  if (remaining === 0) return head;
  return `${head} ${countPhrase(remaining, 'line')} left to check. Press the button again to carry on.`;
}

/** The state of the "Match again with the catalog" form. */
export type RematchState =
  | { readonly status: 'idle'; readonly next: null }
  | { readonly status: 'error'; readonly message: string; readonly next: string | null }
  | { readonly status: 'success'; readonly message: string; readonly next: string | null };

export const rematchIdle: RematchState = { status: 'idle', next: null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The id to continue after, from the hidden field. Empty means start over.
 * Anything else that is not an id is refused, since the field is public input.
 */
export function readCursor(raw: FormDataEntryValue | null): string | null | undefined {
  if (raw === null || raw === '') return null;
  return typeof raw === 'string' && UUID.test(raw) ? raw.toLowerCase() : undefined;
}
