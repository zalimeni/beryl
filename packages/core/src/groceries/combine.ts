/**
 * Combine recipe lines into grocery lines (#294, docs/grocery-sync.md, step 2).
 * Pure: no I/O. Not in the vendor list; the Edge Function does not need it.
 */
import { isEquipmentItem } from '../ingredients/equipment';
import { singularizePhrase } from '../ingredients/singular';
import { DEFAULT_BATCH, scaleAmount } from '../ingredients/scale';
import { normalizeUnit } from '../ingredients/units';
import { displayUnit } from '../ingredients/units-display';

/** How a line is bought. `null` is "Not sure". */
export type GroceryBuyAs = 'pantry' | 'whole' | 'measured';

export const BERYL_MARKER = 'via Beryl';
export const NOTES_LIMIT = 500;

export interface RecipeLineInput {
  recipeId: string;
  recipeTitle: string;
  position: number;
  canonicalIngredientId: string | null;
  ingredientName: string | null;
  item: string | null;
  originalText: string;
  quantity: number | null;
  quantityMax: number | null;
  unit: string | null;
  /** The catalog kind. */
  buyAs: GroceryBuyAs | null;
  /** Per-line override from the recipe editor (#304). May be absent. */
  lineBuyAs?: GroceryBuyAs | null;
  reviewReason: string | null;
  /**
   * The part of the recipe this line refers to ("sauce"), when it names
   * something made in the recipe. The line is not bought unless `buyInstead`.
   */
  madeInRecipe?: string | null;
  /** "Buy this instead": the person chose to buy a line made in the recipe. */
  buyInstead?: boolean;
  /**
   * How many times the recipe is made (#381): 0.5, 1, 2, 3, or 4. Absent
   * means 1. The line's amount is multiplied by it before lines combine.
   */
  batch?: number;
  /** The recipe line's id, for a link to its fix sheet. */
  lineId?: string;
  /** The line is flagged for review (`needs_review`). Its amount cannot be trusted to scale. */
  flagged?: boolean;
}

export interface OpenLineInput {
  id: string;
  status: 'pending' | 'claimed' | 'on_list';
  canonicalIngredientId: string | null;
  itemNorm: string | null;
  buyAs: GroceryBuyAs | null;
  amounts?: unknown;
}

export interface Amount {
  quantity: number;
  /** Canonical unit key, or null for a bare count. */
  unit: string | null;
}

export interface ExistingLine {
  lineId: string;
  action: 'already-on-list' | 'merge' | 'new';
}

export interface DraftGroup {
  key: string;
  name: string;
  buyAs: GroceryBuyAs | null;
  /** True when this ingredient is split across kinds. Set on every part. */
  conflict: boolean;
  notSure: boolean;
  ticked: boolean;
  /** Pantry only: the review step sets it. */
  includeAmount: boolean;
  /** The total needed, kept for every kind (pantry shows "1 tsp needed"). */
  amounts: Amount[];
  amountText: string | null;
  recipeIds: string[];
  recipeTitles: string[];
  sources: { recipeId: string; position: number }[];
  existing: ExistingLine | null;
}

interface Conversion {
  family: string;
  /** How many of the family's base unit one of this unit is. */
  factor: number;
}

/** The only unit pairs that convert. #292 widens this later. One place. */
export const SAFE_CONVERSIONS: Readonly<Record<string, Conversion>> = {
  g: { family: 'metric-weight', factor: 1 },
  kg: { family: 'metric-weight', factor: 1000 },
  ml: { family: 'metric-volume', factor: 1 },
  l: { family: 'metric-volume', factor: 1000 },
  oz: { family: 'imperial-weight', factor: 1 },
  lb: { family: 'imperial-weight', factor: 16 },
};

const round = (n: number): number => Math.round(n * 1e6) / 1e6;

const FRACTIONS: readonly [number, string][] = [
  [1 / 4, '1/4'],
  [1 / 3, '1/3'],
  [1 / 2, '1/2'],
  [2 / 3, '2/3'],
  [3 / 4, '3/4'],
];

/** Up to two decimals; halves, thirds and quarters as fractions. */
export function friendlyNumber(n: number): string {
  const whole = Math.floor(n + 0.005);
  const rest = n - whole;
  if (rest < 0.005) return String(whole);
  const hit = FRACTIONS.find(([v]) => Math.abs(rest - v) < 0.005);
  if (hit) return whole > 0 ? `${whole} ${hit[1]}` : hit[1];
  return String(Math.round(n * 100) / 100);
}

export function formatAmount(a: Amount): string {
  const n = friendlyNumber(a.quantity);
  return a.unit ? `${n} ${displayUnit(a.unit, a.quantity)}` : n;
}

/** Add amounts with the same unit; convert only inside SAFE_CONVERSIONS. */
export function sumAmounts(parts: readonly Amount[]): Amount[] {
  // Bucket key: the family for convertible units, else the unit itself.
  const buckets = new Map<string, Amount[]>();
  for (const p of parts) {
    const conv = p.unit ? SAFE_CONVERSIONS[p.unit] : undefined;
    const key = conv ? `f:${conv.family}` : `u:${p.unit ?? ''}`;
    buckets.set(key, [...(buckets.get(key) ?? []), p]);
  }
  return [...buckets.entries()].flatMap(([key, list]) =>
    key.startsWith('f:')
      ? resolveFamily(list)
      : [{ unit: list[0]!.unit, quantity: round(list.reduce((s, p) => s + p.quantity, 0)) }],
  );
}

function resolveFamily(parts: readonly Amount[]): Amount[] {
  const units = [...new Set(parts.map((p) => p.unit as string))];
  if (units.length === 1) {
    const unit = units[0] as string;
    return [{ unit, quantity: round(parts.reduce((s, p) => s + p.quantity, 0)) }];
  }
  const base = parts.reduce(
    (s, p) => s + p.quantity * (SAFE_CONVERSIONS[p.unit as string]?.factor ?? 1),
    0,
  );
  const ranked = units
    .map((u) => ({ u, f: SAFE_CONVERSIONS[u]?.factor ?? 1 }))
    .sort((a, b) => b.f - a.f);
  const pick = ranked.find((r) => base >= r.f) ?? ranked[ranked.length - 1];
  if (!pick) return [];
  return [{ unit: pick.u, quantity: round(base / pick.f) }];
}

const cap = (s: string): string => (s ? s[0]!.toUpperCase() + s.slice(1) : s);
const clean = (s: string): string => s.replace(/\s+/g, ' ').trim();

function lineKey(l: RecipeLineInput): string {
  if (l.canonicalIngredientId) return `c:${l.canonicalIngredientId}`;
  return `t:${singularizePhrase(clean(l.item ?? '').toLowerCase())}`;
}

function openKey(o: OpenLineInput): string {
  if (o.canonicalIngredientId) return `c:${o.canonicalIngredientId}`;
  return `t:${singularizePhrase(clean(o.itemNorm ?? '').toLowerCase())}`;
}

/** A line that names a part made in the recipe, and that the person has not chosen to buy. */
export function isMadeInRecipe(
  l: Pick<RecipeLineInput, 'madeInRecipe' | 'reviewReason' | 'buyInstead'>,
): boolean {
  return (Boolean(l.madeInRecipe) || l.reviewReason === 'component') && !l.buyInstead;
}

function isSkipped(l: RecipeLineInput): boolean {
  if (isNotBought(l) || isHeldForBatch(l)) return true;
  return !clean(l.item ?? '') && !l.canonicalIngredientId;
}

/** Equipment, and a part that the recipe makes: never bought, so never asked about. */
function isNotBought(l: RecipeLineInput): boolean {
  return l.reviewReason === 'equipment' || isEquipmentItem(l.item) || isMadeInRecipe(l);
}

/**
 * A flagged line that has an amount, in a batch other than 1: the amount is
 * not trusted to scale, so the line waits for the person. A flagged line with
 * no amount ("salt to taste") has nothing to scale and is sent as before.
 */
function isHeldForBatch(l: RecipeLineInput): boolean {
  return Boolean(l.flagged) && l.quantity !== null && (l.batch ?? DEFAULT_BATCH) !== DEFAULT_BATCH;
}

/**
 * The flagged lines with an amount that a batch holds back from the draft (#381). The
 * review asks about each: fix the line, or add it as written with the batch.
 * Lines that are not bought anyway (equipment, made in the recipe) are not held.
 * A flagged line with no amount is not held. It may have no item text: it is still held when it has an amount.
 */
export function heldLines(lines: readonly RecipeLineInput[]): RecipeLineInput[] {
  return lines.filter((l) => !isNotBought(l) && isHeldForBatch(l));
}

/** The line's amount at its batch. Each line is scaled and rounded on its own, then lines combine. */
function lineAmount(l: RecipeLineInput): Amount | null {
  const base = l.quantityMax ?? l.quantity;
  if (base === null || !Number.isFinite(base) || base <= 0) return null;
  // At batch 1 the amount is kept exactly. Rounding is only for scaled amounts.
  const batch = l.batch ?? DEFAULT_BATCH;
  const q = batch === DEFAULT_BATCH ? base : scaleAmount(base, batch);
  const raw = l.unit ? clean(l.unit) : '';
  return { quantity: q, unit: raw ? (normalizeUnit(raw) ?? raw.toLowerCase()) : null };
}

interface Part {
  key: string;
  kind: GroceryBuyAs | null;
  lines: RecipeLineInput[];
  first: number;
}

function openMatch(kind: GroceryBuyAs | null, matches: OpenLineInput[]): ExistingLine | null {
  if (matches.length === 0) return null;
  if (kind === 'whole' || kind === 'pantry') {
    return { lineId: matches[0]!.id, action: 'already-on-list' };
  }
  if (kind === 'measured') {
    const pending = matches.find((m) => m.status === 'pending');
    if (pending) return { lineId: pending.id, action: 'merge' };
    return { lineId: matches[0]!.id, action: 'new' };
  }
  return null;
}

export function buildGroceryDraft(
  lines: readonly RecipeLineInput[],
  openLines: readonly OpenLineInput[] = [],
): DraftGroup[] {
  // 1. Group by ingredient, then split by effective kind.
  const byKey = new Map<string, RecipeLineInput[]>();
  lines
    .filter((l) => !isSkipped(l))
    .forEach((l) => {
      const k = lineKey(l);
      byKey.set(k, [...(byKey.get(k) ?? []), l]);
    });
  const parts: Part[] = [];
  const kindsOf = new Map<string, Set<string>>();
  let order = 0;
  for (const [key, group] of byKey) {
    const catalog = group.find((l) => l.buyAs)?.buyAs ?? null;
    const split = new Map<string, Part>();
    for (const l of group) {
      const kind = l.lineBuyAs ?? catalog;
      const id = kind ?? 'null';
      let p = split.get(id);
      if (!p) {
        p = { key, kind, lines: [], first: order++ };
        split.set(id, p);
      }
      p.lines.push(l);
    }
    kindsOf.set(key, new Set(split.keys()));
    parts.push(...split.values());
  }

  // 2. Build each part.
  const draft = parts.map((p): DraftGroup => {
    const ids: string[] = [];
    const titles: string[] = [];
    for (const l of p.lines) {
      if (ids.includes(l.recipeId)) continue;
      ids.push(l.recipeId);
      titles.push(l.recipeTitle);
    }
    const parts2 = p.lines.map(lineAmount).filter((a): a is Amount => a !== null);
    const amounts = sumAmounts(parts2);
    const named = p.lines.find((l) => l.ingredientName && l.canonicalIngredientId);
    const name = named?.ingredientName
      ? cap(clean(named.ingredientName))
      : clean(p.lines.find((l) => l.item)?.item ?? p.lines[0]?.ingredientName ?? '');
    const existing = openMatch(
      p.kind,
      openLines.filter((o) => openKey(o) === p.key && o.buyAs === p.kind),
    );
    return {
      key: p.key,
      name,
      buyAs: p.kind,
      conflict: (kindsOf.get(p.key)?.size ?? 0) > 1,
      notSure: p.kind === null,
      ticked: p.kind !== 'pantry' && existing?.action !== 'already-on-list',
      includeAmount: false,
      amounts,
      amountText: amounts.length ? amounts.map(formatAmount).join(' + ') : null,
      recipeIds: ids,
      recipeTitles: titles,
      sources: p.lines.map((l) => ({ recipeId: l.recipeId, position: l.position })),
      existing,
    };
  });

  // 3. "Not sure" first, then first appearance (stable).
  const firstOf = new Map(parts.map((p, i) => [draft[i]!, p.first]));
  return [...draft].sort(
    (a, b) => Number(b.notSure) - Number(a.notSure) || firstOf.get(a)! - firstOf.get(b)!,
  );
}

/** "Onions · 3" or "Milk". The caller passes null for whole, and for pantry. */
export function formatLineTitle(name: string, amountText: string | null): string {
  return amountText ? `${name} · ${amountText}` : name;
}

/** The title for a group: no amount for whole, none for pantry unless asked. */
export function groupTitle(
  g: Pick<DraftGroup, 'name' | 'buyAs' | 'includeAmount' | 'amountText'>,
): string {
  const withAmount = g.buyAs === 'whole' ? false : g.buyAs === 'pantry' ? g.includeAmount : true;
  return formatLineTitle(g.name, withAmount ? g.amountText : null);
}

/** "via Beryl · Chilli, Dal", cut on a whole name with "…" to fit 500. */
export function formatLineNotes(recipeTitles: readonly string[]): string {
  const names = recipeTitles.map(clean).filter(Boolean);
  if (names.length === 0) return BERYL_MARKER;
  const full = `${BERYL_MARKER} · ${names.join(', ')}`;
  if (full.length <= NOTES_LIMIT) return full;
  let out = BERYL_MARKER;
  let sep = ' · ';
  for (const n of names) {
    if ((out + sep + n + '…').length > NOTES_LIMIT) break;
    out += sep + n;
    sep = ', ';
  }
  return out === BERYL_MARKER ? `${BERYL_MARKER} · …` : `${out}…`;
}
