// Check and plan the review step's input. Pure.
//
// The page sends only what the person decided. The server action loads the
// recipe lines and the open lines again, so nothing the client says about
// amounts or open lines is trusted (#22).

import {
  BATCHES,
  buildAsWrittenEntries,
  buildGroceryDraft,
  buildSendEntries,
  heldLines,
  SEND_LINES_LIMIT,
  SEND_RECIPES_LIMIT,
  type GroceryBuyAs,
  type GroupChoice,
  type OpenLineWithText,
  type RecipeLineInput,
  type SendBuild,
  type SendEntry,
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

/**
 * The batch for each recipe, from `?batch=<id>:<n>,<id>:<n>` (#381). Only
 * the five batch sizes are kept, only for ids in `recipeIds`, and a batch of
 * 1 is left out because it is the default. Anything else is dropped.
 */
export function parseBatches(
  value: string | string[] | undefined | null,
  recipeIds: readonly string[],
): Record<string, number> {
  const raw = Array.isArray(value) ? value.join(',') : (value ?? '');
  // Built with `Object.fromEntries`: a plain object (it crosses to the client),
  // and a "__proto__" key is only a key. Keys are recipe ids, so they are UUIDs.
  const out = new Map<string, number>();
  for (const part of raw.split(',')) {
    const [id, n, ...extra] = part.split(':');
    if (id === undefined || n === undefined || extra.length > 0) continue;
    const key = id.trim().toLowerCase();
    const batch = Number(n);
    if (!recipeIds.includes(key) || !BATCHES.includes(batch) || batch === 1) continue;
    out.set(key, batch);
  }
  return Object.fromEntries(out);
}

/** The `batch` value for an address: `id:2,id:0.5`. Empty when every batch is 1. */
export function batchParam(batches: Readonly<Record<string, number>>): string {
  return Object.entries(batches)
    .filter(([, batch]) => batch !== 1)
    .map(([id, batch]) => `${id}:${batch}`)
    .join(',');
}

/** Set each line's batch from its recipe's batch. */
export function applyBatches(
  lines: readonly RecipeLineInput[],
  batches: Readonly<Record<string, number>>,
): RecipeLineInput[] {
  return lines.map((l) => ({ ...l, batch: batches[l.recipeId] ?? 1 }));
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
  /** The batch of each recipe that is not 1 (#381). */
  batches: Record<string, number>;
  /** Flagged lines in a batch that the person chose to add as written. */
  asWritten: BuyInstead[];
  choices: Record<string, GroupChoice>;
  /**
   * The basket rows this review was built from (id and batch). Sent with a
   * basket review so the send claims exactly those rows. Empty for a
   * `?recipes=` review.
   */
  basket: { id: string; batch: number }[];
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

  const batchMap = new Map<string, number>();
  const rawBatches = raw.batches ?? {};
  if (!isObject(rawBatches)) return BAD;
  for (const [id, batch] of Object.entries(rawBatches)) {
    if (!recipeIds.includes(id.toLowerCase())) return BAD;
    if (typeof batch !== 'number' || !BATCHES.includes(batch)) return BAD;
    if (batch !== 1) batchMap.set(id.toLowerCase(), batch);
  }
  const batches: Record<string, number> = Object.fromEntries(batchMap);

  const asWritten: BuyInstead[] = [];
  const rawWritten = raw.asWritten ?? [];
  if (!Array.isArray(rawWritten) || rawWritten.length > MAX_PICKS) return BAD;
  for (const b of rawWritten) {
    if (!isObject(b)) return BAD;
    const { recipeId, position } = b;
    if (typeof recipeId !== 'string' || !recipeIds.includes(recipeId.toLowerCase())) return BAD;
    if (typeof position !== 'number' || !Number.isInteger(position)) return BAD;
    asWritten.push({ recipeId: recipeId.toLowerCase(), position });
  }

  const basket: { id: string; batch: number }[] = [];
  const rawBasket = raw.basket ?? [];
  if (!Array.isArray(rawBasket) || rawBasket.length > SEND_RECIPES_LIMIT) return BAD;
  for (const b of rawBasket) {
    if (!isObject(b)) return BAD;
    const { id, batch } = b;
    if (typeof id !== 'string' || !UUID.test(id)) return BAD;
    if (typeof batch !== 'number' || !BATCHES.includes(batch)) return BAD;
    basket.push({ id: id.toLowerCase(), batch });
  }

  // `Object.fromEntries` makes own properties, so a "__proto__" key is only a key.
  const choiceMap = new Map<string, GroupChoice>();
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
    choiceMap.set(id, { ticked: c.ticked, includeAmount: c.includeAmount, amountText: text });
  }
  const choices: Record<string, GroupChoice> = Object.fromEntries(choiceMap);
  return { ok: true, value: { recipeIds, picks, buyInstead, batches, asWritten, choices, basket } };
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
  input: Pick<ReviewInput, 'picks' | 'choices'> & {
    buyInstead?: readonly BuyInstead[];
    batches?: Readonly<Record<string, number>>;
    asWritten?: readonly BuyInstead[];
  },
): SendPlan {
  const marked = applyBuyInstead(applyBatches(lines, input.batches ?? {}), input.buyInstead ?? []);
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
  const built = buildSendEntries(draft, input.choices, openLines);
  const build = built.ok ? withAsWritten(built, marked, input.asWritten ?? []) : built;
  return { build, catalogSaves };
}

/**
 * Add the flagged lines that the person chose to add as written (#381). Only
 * a line that a batch really holds back counts, so a stale choice for a line
 * that was fixed since is ignored.
 */
function withAsWritten(
  built: Extract<SendBuild, { ok: true }>,
  lines: readonly RecipeLineInput[],
  chosen: readonly BuyInstead[],
): SendBuild {
  const keys = new Set(chosen.map((c) => `${c.recipeId}:${c.position}`));
  const picked = heldLines(lines).filter((l) => keys.has(`${l.recipeId}:${l.position}`));
  const extra: SendEntry[] = buildAsWrittenEntries(picked);
  const entries = [...built.entries, ...extra];
  if (entries.length > SEND_LINES_LIMIT) return { ok: false, reason: 'too-many' };
  return { ...built, entries };
}
