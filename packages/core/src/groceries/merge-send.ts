/**
 * From a reviewed draft to the lines for `grocery_queue_send` (#22, #296).
 * Pure: no I/O. Not in the vendor list; the Edge Function does not need it.
 *
 * Two jobs:
 * - `mergeSendAmounts`: a merge replaces the pending line's amounts, so the
 *   caller sends the open line's amounts plus the group's, not the group's.
 * - `buildSendEntries`: one entry for each ticked group, with the limits of
 *   the SQL function applied (200 characters, no empty name, every kind set).
 */
import { batchLabel, DEFAULT_BATCH } from '../ingredients/scale';
import { singularizePhrase } from '../ingredients/singular';
import {
  formatAmount,
  sumAmounts,
  type Amount,
  type DraftGroup,
  type GroceryBuyAs,
  type OpenLineInput,
  type RecipeLineInput,
} from './combine';

/** `grocery_queue_send` accepts text of 1 to 200 characters. */
export const SEND_TEXT_LIMIT = 200;
/** ... at most 20 amounts a line, 50 recipes a line, 200 lines a call. */
export const SEND_AMOUNTS_LIMIT = 20;
export const SEND_RECIPES_LIMIT = 50;
export const SEND_LINES_LIMIT = 200;

/** The open line's fields that a merge needs. `amounts` is the stored JSON. */
export interface OpenLineAmounts {
  amounts?: unknown;
  amountText?: string | null;
}

export interface MergedAmounts {
  amounts: Amount[];
  amountText: string | null;
}

const clean = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** Cut to `limit` characters (code points, as Postgres counts) and trim. */
export function cutText(text: string, limit: number = SEND_TEXT_LIMIT): string {
  const chars = Array.from(text);
  return chars.length <= limit ? text.trim() : chars.slice(0, limit).join('').trim();
}

/** The stored `amounts` JSON of a line, keeping only usable amounts. */
export function parseStoredAmounts(value: unknown): Amount[] {
  if (!Array.isArray(value)) return [];
  const out: Amount[] = [];
  for (const raw of value) {
    if (typeof raw !== 'object' || raw === null) continue;
    const { quantity, unit } = raw as { quantity?: unknown; unit?: unknown };
    if (typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity <= 0) continue;
    if (unit !== null && typeof unit !== 'string') continue;
    out.push({ quantity, unit });
  }
  return out;
}

const textOf = (amounts: readonly Amount[]): string | null =>
  amounts.length ? amounts.map(formatAmount).join(' + ') : null;

/**
 * The amounts to send for a merge: the open line's plus the group's, summed,
 * and the combined text. With no open line the group's amounts stand alone.
 *
 * `editedText` is a text the person typed over the group's amount. The
 * numbers no longer describe it, so the amounts are empty and the text is
 * joined to the open line's text with " + ". When the open line has text but
 * no amounts (an earlier edit), the group's text is joined the same way.
 */
export function mergeSendAmounts(
  open: OpenLineAmounts | null,
  group: Pick<DraftGroup, 'amounts' | 'amountText'>,
  editedText: string | null = null,
): MergedAmounts {
  const edited = editedText === null ? null : clean(editedText) || null;
  const openAmounts = open ? parseStoredAmounts(open.amounts) : [];
  const openText = open?.amountText ? clean(open.amountText) : null;
  const join = (...parts: (string | null)[]): string | null =>
    parts.filter((p): p is string => Boolean(p)).join(' + ') || null;

  if (edited !== null && edited !== group.amountText) {
    return { amounts: [], amountText: join(openText, edited) };
  }
  if (open && openAmounts.length === 0 && openText) {
    return { amounts: [], amountText: join(openText, group.amountText) };
  }
  const amounts = sumAmounts([...openAmounts, ...group.amounts]);
  return { amounts, amountText: textOf(amounts) };
}

/** What the person decided for one group in the review. */
export interface GroupChoice {
  ticked: boolean;
  /** Pantry only. */
  includeAmount: boolean;
  /** The text typed over the amount of a measured group, or null if untouched. */
  amountText: string | null;
}

/** One line for `grocery_queue_send`. The same shape as `SendGroceryLine`. */
export interface SendEntry {
  canonicalIngredientId: string | null;
  itemNorm: string;
  title: string;
  buyAs: GroceryBuyAs;
  amountText: string | null;
  amounts: Amount[];
  recipeIds: string[];
  mergeInto: string | null;
}

/** The id of a group in the review: its key and its kind. Stable for one draft. */
export function groupId(g: Pick<DraftGroup, 'key' | 'buyAs'>): string {
  return `${g.key}|${g.buyAs ?? 'none'}`;
}

/** The normalised item text for a group: lower case, singular, never the catalog id. */
export function groupItemNorm(g: Pick<DraftGroup, 'key' | 'name'>): string {
  const text = g.key.startsWith('t:')
    ? g.key.slice(2)
    : singularizePhrase(clean(g.name).toLowerCase());
  return cutText(text);
}

export type SendBuild =
  | { ok: true; entries: SendEntry[]; skippedEmpty: number }
  | { ok: false; reason: 'not-sure'; names: string[] }
  | { ok: false; reason: 'too-many' };

export type OpenLineWithText = OpenLineInput & { amountText?: string | null };

/**
 * One entry for each ticked group. Refuses when a ticked group is still
 * under "Not sure": the function needs a kind. A group with an empty name is
 * left out and counted. An unticked group is left out.
 */
export function buildSendEntries(
  draft: readonly DraftGroup[],
  choices: Readonly<Record<string, GroupChoice | undefined>>,
  openLines: readonly OpenLineWithText[] = [],
): SendBuild {
  const ticked = draft.filter((g) => choices[groupId(g)]?.ticked ?? g.ticked);
  const unsure = ticked.filter((g) => g.buyAs === null);
  if (unsure.length) return { ok: false, reason: 'not-sure', names: unsure.map((g) => g.name) };

  const entries: SendEntry[] = [];
  let skippedEmpty = 0;
  for (const g of ticked) {
    const kind = g.buyAs as GroceryBuyAs;
    const choice = choices[groupId(g)];
    const itemNorm = groupItemNorm(g);
    if (!clean(g.name) || !itemNorm || g.recipeIds.length === 0) {
      skippedEmpty += 1;
      continue;
    }
    const edited = kind === 'measured' && choice?.amountText != null ? choice.amountText : null;
    const open =
      kind === 'measured' && g.existing?.action === 'merge'
        ? (openLines.find((o) => o.id === g.existing?.lineId) ?? null)
        : null;

    let amounts: Amount[] = [];
    let amountText: string | null = null;
    if (kind === 'measured') {
      if (open) {
        ({ amounts, amountText } = mergeSendAmounts(open, g, edited));
      } else if (edited !== null && clean(edited) !== g.amountText) {
        amountText = clean(edited) || null;
      } else {
        amounts = g.amounts;
        amountText = g.amountText;
      }
    } else if (kind === 'pantry' && choice?.includeAmount && g.amountText) {
      amounts = g.amounts;
      amountText = g.amountText;
    }
    if (amountText !== null) amountText = cutText(amountText) || null;
    if (amountText === null) amounts = [];

    entries.push({
      canonicalIngredientId: g.key.startsWith('c:') ? g.key.slice(2) : null,
      itemNorm,
      // The name only: the pull adds " · amount_text" itself.
      title: cutText(clean(g.name)),
      buyAs: kind,
      amountText,
      amounts: amounts
        .slice(0, SEND_AMOUNTS_LIMIT)
        .map((a) => ({ quantity: a.quantity, unit: a.unit })),
      recipeIds: g.recipeIds.slice(0, SEND_RECIPES_LIMIT),
      mergeInto: open ? open.id : null,
    });
  }
  if (entries.length > SEND_LINES_LIMIT) return { ok: false, reason: 'too-many' };
  return { ok: true, entries, skippedEmpty };
}

/** " • x2": the batch, appended to a flagged line that is sent as written. */
export function batchSuffix(batch: number): string {
  return ` • x${batchLabel(batch)}`;
}

/**
 * The text of a flagged line sent as written (#381): the line as the recipe
 * has it, then " • x<batch>". The suffix is kept whole when the text is cut
 * to fit the 200 characters of the send function.
 */
export function asWrittenTitle(line: Pick<RecipeLineInput, 'originalText' | 'batch'>): string {
  const suffix = batchSuffix(line.batch ?? DEFAULT_BATCH);
  return cutText(clean(line.originalText), SEND_TEXT_LIMIT - Array.from(suffix).length) + suffix;
}

/**
 * Entries for flagged lines that the person chose to add as written. Each is
 * a whole item with no amount: the text says what is wanted. The same text
 * from two recipes is one entry that serves both. A line with no text is left out.
 */
export function buildAsWrittenEntries(lines: readonly RecipeLineInput[]): SendEntry[] {
  const byText = new Map<string, SendEntry>();
  for (const l of lines) {
    if (!clean(l.originalText)) continue;
    const title = asWrittenTitle(l);
    const itemNorm = title.toLowerCase();
    const existing = byText.get(itemNorm);
    if (existing) {
      if (!existing.recipeIds.includes(l.recipeId)) existing.recipeIds.push(l.recipeId);
      continue;
    }
    byText.set(itemNorm, {
      canonicalIngredientId: null,
      itemNorm,
      title,
      buyAs: 'whole',
      amountText: null,
      amounts: [],
      recipeIds: [l.recipeId],
      mergeInto: null,
    });
  }
  return [...byText.values()];
}
