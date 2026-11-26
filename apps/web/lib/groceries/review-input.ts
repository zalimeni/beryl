// Check and plan the review step's input. Pure.
//
// The page sends only what the person decided. The server action loads the
// recipe lines and the open lines again, so nothing the client says about
// amounts or open lines is trusted (#22).

import {
  buildGroceryDraft,
  buildSendEntries,
  SEND_LINES_LIMIT,
  SEND_RECIPES_LIMIT,
  type GroceryBuyAs,
  type GroupChoice,
  type OpenLineWithText,
  type RecipeLineInput,
  type SendBuild,
} from '@beryl/core';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KINDS: readonly GroceryBuyAs[] = ['pantry', 'whole', 'measured'];

export const MAX_AMOUNT_TEXT = 200;
export const MAX_PICKS = SEND_LINES_LIMIT * 10;
export const MAX_CHOICES = SEND_LINES_LIMIT * 3;

/** Recipe ids from `?recipes=a,b`. Bad, repeated, and extra ids are dropped. */
export function parseRecipeIds(value: string | string[] | undefined | null): string[] {
  const raw = Array.isArray(value) ? value.join(',') : (value ?? '');
  const ids = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s) => UUID.test(s));
  return [...new Set(ids)].slice(0, SEND_RECIPES_LIMIT);
}

/** A kind picked for one recipe line, for this send. */
export interface KindPick {
  recipeId: string;
  position: number;
  kind: GroceryBuyAs;
}

/** A recipe line that the person chose to buy though the recipe makes it. */
export interface BuyInstead {
  recipeId: string;
  position: number;
}

export interface ReviewInput {
  recipeIds: string[];
  picks: KindPick[];
  /** Lines made in the recipe that the person wants on the list anyway. */
  buyInstead: BuyInstead[];
  choices: Record<string, GroupChoice>;
}

export type ParsedInput = { ok: true; value: ReviewInput } | { ok: false; message: string };

const BAD = {
  ok: false,
  message: 'That review is not valid. Reload the page and try again.',
} as const;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Check the value that the review form sends. Anything odd is refused. */
export function parseReviewInput(raw: unknown): ParsedInput {
  if (!isObject(raw)) return BAD;
  const recipeIds = parseRecipeIds(
    Array.isArray(raw.recipeIds) ? (raw.recipeIds as string[]).join(',') : '',
  );
  if (recipeIds.length === 0) return BAD;

  const picks: KindPick[] = [];
  if (!Array.isArray(raw.picks) || raw.picks.length > MAX_PICKS) return BAD;
  for (const p of raw.picks) {
    if (!isObject(p)) return BAD;
    const { recipeId, position, kind } = p;
    if (typeof recipeId !== 'string' || !recipeIds.includes(recipeId.toLowerCase())) return BAD;
    if (typeof position !== 'number' || !Number.isInteger(position)) return BAD;
    if (typeof kind !== 'string' || !KINDS.includes(kind as GroceryBuyAs)) return BAD;
    picks.push({ recipeId: recipeId.toLowerCase(), position, kind: kind as GroceryBuyAs });
  }

  const buyInstead: BuyInstead[] = [];
  const rawInstead = raw.buyInstead ?? [];
  if (!Array.isArray(rawInstead) || rawInstead.length > MAX_PICKS) return BAD;
  for (const b of rawInstead) {
    if (!isObject(b)) return BAD;
    const { recipeId, position } = b;
    if (typeof recipeId !== 'string' || !recipeIds.includes(recipeId.toLowerCase())) return BAD;
    if (typeof position !== 'number' || !Number.isInteger(position)) return BAD;
    buyInstead.push({ recipeId: recipeId.toLowerCase(), position });
  }

  // No prototype, so a "__proto__" key is only a key.
  const choices: Record<string, GroupChoice> = Object.create(null);
  if (!isObject(raw.choices)) return BAD;
  const entries = Object.entries(raw.choices);
  if (entries.length > MAX_CHOICES) return BAD;
  for (const [id, c] of entries) {
    if (!isObject(c) || typeof c.ticked !== 'boolean' || typeof c.includeAmount !== 'boolean') {
      return BAD;
    }
    const text = c.amountText;
    if (text !== null && typeof text !== 'string') return BAD;
    if (typeof text === 'string' && Array.from(text).length > MAX_AMOUNT_TEXT) {
      return { ok: false, message: `Keep each amount to ${MAX_AMOUNT_TEXT} characters or fewer.` };
    }
    choices[id] = { ticked: c.ticked, includeAmount: c.includeAmount, amountText: text };
  }
  return { ok: true, value: { recipeIds, picks, buyInstead, choices } };
}

/** Set the picked kind on the lines, for this send only. */
export function applyPicks(
  lines: readonly RecipeLineInput[],
  picks: readonly KindPick[],
): RecipeLineInput[] {
  const byLine = new Map(picks.map((p) => [`${p.recipeId}:${p.position}`, p.kind]));
  return lines.map((l) => {
    const kind = byLine.get(`${l.recipeId}:${l.position}`);
    return kind ? { ...l, lineBuyAs: kind } : l;
  });
}

/** Mark the made-in-recipe lines that the person chose to buy, for this send only. */
export function applyBuyInstead(
  lines: readonly RecipeLineInput[],
  chosen: readonly BuyInstead[],
): RecipeLineInput[] {
  const keys = new Set(chosen.map((b) => `${b.recipeId}:${b.position}`));
  return lines.map((l) =>
    keys.has(`${l.recipeId}:${l.position}`) ? { ...l, buyInstead: true } : l,
  );
}

export interface CatalogSave {
  canonicalIngredientId: string;
  kind: GroceryBuyAs;
}

export interface SendPlan {
  build: SendBuild;
  /** Kinds to save to the catalog: "Not sure" groups with a catalog row. */
  catalogSaves: CatalogSave[];
}

/**
 * Build the send from fresh lines and fresh open lines. A group that was
 * "Not sure" and has a catalog ingredient gets its kind saved. A line with no
 * catalog ingredient counts for this send only (owner decision, Q6).
 */
export function planSend(
  lines: readonly RecipeLineInput[],
  openLines: readonly OpenLineWithText[],
  input: Pick<ReviewInput, 'picks' | 'choices'> & { buyInstead?: readonly BuyInstead[] },
): SendPlan {
  const marked = applyBuyInstead(lines, input.buyInstead ?? []);
  const baseline = buildGroceryDraft(marked, openLines);
  const picked = new Map(input.picks.map((p) => [`${p.recipeId}:${p.position}`, p.kind]));
  const catalogSaves: CatalogSave[] = [];
  for (const g of baseline) {
    if (!g.notSure || !g.key.startsWith('c:')) continue;
    const kinds = new Set(g.sources.map((s) => picked.get(`${s.recipeId}:${s.position}`)));
    const [kind] = kinds;
    if (kinds.size === 1 && kind) {
      catalogSaves.push({ canonicalIngredientId: g.key.slice(2), kind });
    }
  }
  const draft = buildGroceryDraft(applyPicks(marked, input.picks), openLines);
  const build = buildSendEntries(draft, input.choices, openLines);
  return { build, catalogSaves };
}
