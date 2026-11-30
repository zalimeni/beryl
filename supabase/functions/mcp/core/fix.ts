// GENERATED from packages/core/src/connector/fix.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// The connector's fix tools, as pure functions: the checks on `fix_lines`
// input, the reading and line text a fix gives, and the first-reading record
// that goes with it. They follow the Fix line sheet's rules
// (apps/web/lib/corrections/fix-reading.ts and line-sheet.ts), and a test in
// apps/web compares the two. No I/O.

import { componentParts } from './component.ts';
import { buildLineText } from './line-text.ts';
import { buildCatalogIndex, matchLineItem, type CatalogEntry } from './match.ts';
import { buildParserReading, type ParserReading } from './reading.ts';
import { parseIngredientLine } from './parse.ts';
import { reviewReasonsWithMatch, toRecipeIngredientRows } from './rows.ts';
import { UNIT_TABLE } from './units.ts';
import { cleanUntrusted } from './untrusted.ts';
import { PARSER_VERSION } from './version.ts';

/** A fix argument is wrong. The message is shown to the assistant. */
export class FixInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FixInputError';
  }
}

/** Limits that match the Fix line sheet, plus the batch size. */
export const FIX_LIMITS = {
  fixesPerCall: 50,
  quantityMax: 100_000,
  note: 300,
  ingredient: 100,
  lineText: 300,
  amountChars: 40,
} as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const UNIT_KEYS: readonly string[] = UNIT_TABLE.map((unit) => unit.key);

/** One fix, checked. The ingredient is an id, a name to look up, or neither. */
export interface FixRequest {
  lineId: string;
  quantity: number | null;
  quantityMax: number | null;
  unit: string | null;
  note: string | null;
  ingredientId: string | null;
  /** Lowercase catalog name or alias to look up. Null when none. */
  ingredientName: string | null;
}

/** Lowercase, trim, and collapse runs of spaces, as the Fix line sheet does. */
export function normalizeName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Read an amount such as "2", "1.5", "1/2", or "1 1/2". Null when the text is
 * not an amount. At most four decimals.
 */
export function parseAmount(raw: string): number | null {
  const text = raw.trim().replace(',', '.');
  let match: RegExpMatchArray | null;
  let value: number;
  if (/^\d{1,6}(?:\.\d{1,4})?$/.test(text)) {
    value = Number(text);
  } else if ((match = text.match(/^(\d{1,6})\s+(\d{1,3})\/(\d{1,3})$/))) {
    if (Number(match[3]) === 0) return null;
    value = Number(match[1]) + Number(match[2]) / Number(match[3]);
  } else if ((match = text.match(/^(\d{1,3})\/(\d{1,3})$/))) {
    if (Number(match[2]) === 0) return null;
    value = Number(match[1]) / Number(match[2]);
  } else {
    return null;
  }
  return Number(value.toFixed(4));
}

const RANGE = /^\s*(.+?)\s*(?:-|–|—|\bto\b)\s*(.+?)\s*$/i;

function oneAmount(text: string): number {
  const value = parseAmount(text);
  if (value === null) throw new FixInputError('amount must be a number such as 2 or 1/2');
  if (value <= 0) throw new FixInputError('amount must be more than zero');
  if (value > FIX_LIMITS.quantityMax) throw new FixInputError('amount is too large');
  return value;
}

/** The amount text, as "2", "1 1/2", or a range "3-4". Empty means none. */
export function parseAmountText(text: string): {
  quantity: number | null;
  quantityMax: number | null;
} {
  const trimmed = text.trim();
  if (trimmed === '') return { quantity: null, quantityMax: null };
  if (parseAmount(trimmed) !== null) return { quantity: oneAmount(trimmed), quantityMax: null };
  const range = RANGE.exec(trimmed);
  if (range === null) throw new FixInputError('amount must be a number such as 2 or 1/2');
  const low = oneAmount(range[1]!);
  const high = oneAmount(range[2]!);
  if (high < low) throw new FixInputError('the upper amount must not be below the lower amount');
  // Equal ends are one amount, as the parser reads "2-2".
  return { quantity: low, quantityMax: high === low ? null : high };
}

type Args = Record<string, unknown>;

function text(args: Args, key: string, max: number): string | null {
  const value = args[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new FixInputError(`${key} must be text`);
  if ([...value].length > max) throw new FixInputError(`${key} must be at most ${max} characters`);
  return value;
}

const FIX_KEYS = ['line_id', 'amount', 'unit', 'ingredient_id', 'ingredient', 'note'];

/** Check one fix. */
export function parseFix(raw: unknown): FixRequest {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new FixInputError('each fix must be an object');
  }
  const args = raw as Args;
  for (const key of Object.keys(args)) {
    if (!FIX_KEYS.includes(key)) throw new FixInputError(`unknown fix field: ${key.slice(0, 40)}`);
  }
  const lineId = text(args, 'line_id', 36);
  if (lineId === null || !UUID.test(lineId)) throw new FixInputError('line_id must be a line id');

  const amount = parseAmountText(text(args, 'amount', FIX_LIMITS.amountChars) ?? '');
  const unit = text(args, 'unit', 40) ?? '';
  if (unit !== '' && !UNIT_KEYS.includes(unit)) {
    throw new FixInputError(`unit must be one of the listed unit keys, or empty`);
  }
  // Hidden characters are dropped, so the note reads the same in the app and for Claude.
  const note = (cleanUntrusted(text(args, 'note', FIX_LIMITS.note), FIX_LIMITS.note) ?? '')
    .replace(/\s+/g, ' ')
    .trim();

  const ingredientId = text(args, 'ingredient_id', 36);
  const name = text(args, 'ingredient', FIX_LIMITS.ingredient * 2);
  if (ingredientId !== null && name !== null) {
    throw new FixInputError('give ingredient_id or ingredient, not both');
  }
  if (ingredientId === null && name === null) {
    throw new FixInputError('give ingredient_id, or ingredient (empty for none)');
  }
  if (ingredientId !== null && !UUID.test(ingredientId)) {
    throw new FixInputError('ingredient_id must be an ingredient id');
  }
  const ingredientName = name === null ? null : normalizeName(name);
  // eslint-disable-next-line no-control-regex
  if (ingredientName !== null && /[\u0000-\u001f\u007f]/.test(ingredientName)) {
    throw new FixInputError('ingredient must use letters and numbers only');
  }
  if (ingredientName !== null && [...ingredientName].length > FIX_LIMITS.ingredient) {
    throw new FixInputError(`ingredient must be at most ${FIX_LIMITS.ingredient} characters`);
  }
  return {
    lineId: lineId.toLowerCase(),
    ...amount,
    unit: unit === '' ? null : unit,
    note: note === '' ? null : note,
    ingredientId: ingredientId === null ? null : ingredientId.toLowerCase(),
    ingredientName: ingredientName === '' ? null : ingredientName,
  };
}

/** Check the `fixes` argument: one to fifty fixes, each line once. */
export function parseFixes(args: Args): FixRequest[] {
  for (const key of Object.keys(args)) {
    if (key !== 'fixes') throw new FixInputError(`unknown argument: ${key.slice(0, 40)}`);
  }
  const list = args['fixes'];
  if (!Array.isArray(list) || list.length === 0) throw new FixInputError('fixes must be a list');
  if (list.length > FIX_LIMITS.fixesPerCall) {
    throw new FixInputError(`send at most ${FIX_LIMITS.fixesPerCall} fixes per call`);
  }
  const fixes = list.map(parseFix);
  const seen = new Set<string>();
  for (const fix of fixes) {
    if (seen.has(fix.lineId)) throw new FixInputError('each line may appear once');
    seen.add(fix.lineId);
  }
  return fixes;
}

/** What a fix writes for one line, built from a checked request. */
export interface FixPayload {
  line_id: string;
  /** The `reading` argument of `fix_ingredient_line`. Every key is sent. */
  reading: {
    quantity: number | null;
    quantity_max: number | null;
    unit: string | null;
    note: string | null;
    canonical_ingredient_id: string | null;
  };
  correction: { parsed: ParserReading; parser_version: string; flag_reasons: string[] };
  /** The line text rebuilt from the fields. */
  original_text: string;
  /** The item the parser reads from that text. */
  item: string | null;
}

/** The parts of a stored line the first reading depends on. */
export interface StoredLine {
  original_text: string;
  canonical_ingredient_id: string | null;
}

/**
 * The first reading of a flagged line, from its stored text and the current
 * parser, as the app builds it (apps/web/lib/corrections/context.ts). Never
 * from the assistant's input.
 */
export function buildFixContext(line: StoredLine): FixPayload['correction'] {
  const parsed = parseIngredientLine(line.original_text);
  const reasons = reviewReasonsWithMatch(parsed, {
    id: line.canonical_ingredient_id,
    method: line.canonical_ingredient_id === null ? 'none' : 'name',
  });
  return {
    parsed: buildParserReading(parsed),
    parser_version: PARSER_VERSION,
    flag_reasons: reasons,
  };
}

/**
 * The write for one fix. `item` is the ingredient name for the line text: the
 * catalog name for an id, the typed name for a name. `canonicalId` is the
 * catalog entry found for it, or null for none.
 */
export function buildFixPayload(
  line: StoredLine,
  fix: FixRequest,
  item: string,
  canonicalId: string | null,
): FixPayload {
  const originalText = buildLineText({
    quantity: fix.quantity,
    quantityMax: fix.quantityMax,
    unit: fix.unit,
    item,
    note: fix.note,
  });
  if (originalText === '')
    throw new FixInputError('a fix needs an ingredient, an amount, or a note');
  if (originalText.length > FIX_LIMITS.lineText) {
    throw new FixInputError(`the line must be ${FIX_LIMITS.lineText} characters or fewer`);
  }
  return {
    line_id: fix.lineId,
    reading: {
      quantity: fix.quantity,
      quantity_max: fix.quantityMax,
      unit: fix.unit,
      note: fix.note,
      canonical_ingredient_id: canonicalId,
    },
    correction: buildFixContext(line),
    original_text: originalText,
    item: parseIngredientLine(originalText).item,
  };
}

// Not an ingredient, split, and create ingredient ------------------------

/** Limits of the three other write tools. They match the app's forms. */
export const EDIT_LIMITS = {
  /** Lines, splits, or ingredients per call. */
  perCall: 50,
  /** A split line has at least this many parts, and at most the second. */
  partsMin: 2,
  partsMax: 4,
  /** A part is a line of the recipe, as in the Fix line sheet. */
  partChars: 300,
  /** A catalog name or alias, as in the New ingredient form. */
  nameChars: 100,
  aliases: 10,
} as const;

/** Labels of the `food_group`, `shelf_life_class`, and `grocery_buy_as` enums. */
export const FOOD_GROUP_VALUES = [
  'vegetable',
  'fruit',
  'grain',
  'protein',
  'dairy',
  'legume',
  'nut_seed',
  'fat_oil',
  'herb_spice',
  'sweetener',
  'condiment',
  'beverage',
  'other',
] as const;
export const SHELF_LIFE_VALUES = ['staple', 'long_life', 'perishable'] as const;
export const BUY_AS_VALUES = ['pantry', 'whole', 'measured'] as const;

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

function checkedKeys(args: Args, allowed: readonly string[], what: string): void {
  for (const key of Object.keys(args)) {
    if (!allowed.includes(key)) throw new FixInputError(`unknown ${what}: ${key.slice(0, 40)}`);
  }
}

function oneList(args: Args, key: string): unknown[] {
  const list = args[key];
  if (!Array.isArray(list) || list.length === 0) throw new FixInputError(`${key} must be a list`);
  if (list.length > EDIT_LIMITS.perCall) {
    throw new FixInputError(`send at most ${EDIT_LIMITS.perCall} in ${key} per call`);
  }
  return list;
}

function asObject(raw: unknown, what: string): Args {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new FixInputError(`each ${what} must be an object`);
  }
  return raw as Args;
}

function lineIdOf(raw: unknown): string {
  if (typeof raw !== 'string' || !UUID.test(raw))
    throw new FixInputError('line_id must be a line id');
  return raw.toLowerCase();
}

/** Check the `line_ids` argument of `mark_not_ingredient`: one to fifty lines, each once. */
export function parseMarkLines(args: Args): string[] {
  checkedKeys(args, ['line_ids'], 'argument');
  const ids = oneList(args, 'line_ids').map(lineIdOf);
  if (new Set(ids).size !== ids.length) throw new FixInputError('each line may appear once');
  return ids;
}

/** One split: a To fix line, and the 2 to 4 lines that replace it. */
export interface SplitRequest {
  lineId: string;
  parts: string[];
}

/**
 * Check the `splits` argument of `split_lines`. Each part is a line of the
 * recipe: trimmed, 1 to 300 characters, on one line, as `splitSheetAction`
 * requires.
 */
export function parseSplits(args: Args): SplitRequest[] {
  checkedKeys(args, ['splits'], 'argument');
  const splits = oneList(args, 'splits').map((raw): SplitRequest => {
    const one = asObject(raw, 'split');
    checkedKeys(one, ['line_id', 'parts'], 'split field');
    const parts = one['parts'];
    if (
      !Array.isArray(parts) ||
      parts.length < EDIT_LIMITS.partsMin ||
      parts.length > EDIT_LIMITS.partsMax
    ) {
      throw new FixInputError(
        `parts must be ${EDIT_LIMITS.partsMin} to ${EDIT_LIMITS.partsMax} lines of text`,
      );
    }
    const texts = parts.map((part) => {
      if (typeof part !== 'string') throw new FixInputError('each part must be text');
      const trimmed = part.trim();
      if (trimmed === '') throw new FixInputError('write every part, one ingredient each');
      if ([...trimmed].length > EDIT_LIMITS.partChars) {
        throw new FixInputError(`a part must be at most ${EDIT_LIMITS.partChars} characters`);
      }
      if (CONTROL.test(trimmed)) throw new FixInputError('a part must be one line of plain text');
      return trimmed;
    });
    return { lineId: lineIdOf(one['line_id']), parts: texts };
  });
  const seen = new Set<string>();
  for (const split of splits) {
    if (seen.has(split.lineId)) throw new FixInputError('each line may appear once');
    seen.add(split.lineId);
  }
  return splits;
}

/** A row for `split_ingredient_lines`: the keys the function reads. */
export interface SplitPartRow {
  original_text: string;
  quantity: number | null;
  quantity_max: number | null;
  unit: string | null;
  canonical_ingredient_id: string | null;
  note: string | null;
  needs_review: boolean;
  item: string | null;
  flag_only_unmatched: boolean;
}

/** The catalog and the part names of a recipe, for reading split parts. */
export interface SplitContext {
  catalog: readonly CatalogEntry[];
  /** Section headings of the recipe's lines, for "all of the sauce" lines. */
  sectionNames: readonly string[];
}

/**
 * Read each part as the recipe editor does (the parser, then the catalog),
 * so a split line is saved as the app's split saves it. A part that reads
 * as a section heading is refused: it is not a line.
 */
export function readSplitParts(
  parts: readonly string[],
  section: string | null,
  context: SplitContext,
): SplitPartRow[] {
  const index = buildCatalogIndex(context.catalog);
  const known = componentParts({ sectionNames: context.sectionNames });
  return parts.map((text) => {
    const parsed = parseIngredientLine(text);
    if (parsed.isSectionHeader) {
      throw new FixInputError('a part reads as a section heading; write an ingredient line');
    }
    const match =
      parsed.item === null
        ? { id: null, method: 'none' as const }
        : matchLineItem(parsed.item, index);
    const [row] = toRecipeIngredientRows([{ ...parsed, section }], [match], known);
    if (row === undefined) throw new FixInputError('a part could not be read');
    return {
      original_text: row.original_text,
      quantity: row.quantity,
      quantity_max: row.quantity_max,
      unit: row.unit,
      canonical_ingredient_id: row.canonical_ingredient_id,
      note: row.note,
      needs_review: row.needs_review,
      item: row.item,
      flag_only_unmatched: row.flag_only_unmatched,
    };
  });
}

/** One catalog ingredient to add. Names are lowercase with single spaces. */
export interface NewIngredient {
  name: string;
  foodGroup: (typeof FOOD_GROUP_VALUES)[number] | null;
  shelfLife: (typeof SHELF_LIFE_VALUES)[number] | null;
  buyAs: (typeof BUY_AS_VALUES)[number] | null;
  aliases: string[];
}

function catalogName(raw: unknown, what: string): string {
  if (typeof raw !== 'string') throw new FixInputError(`${what} must be text`);
  const name = normalizeName(raw);
  if (name === '') throw new FixInputError(`${what} must not be blank`);
  if ([...name].length > EDIT_LIMITS.nameChars) {
    throw new FixInputError(`${what} must be at most ${EDIT_LIMITS.nameChars} characters`);
  }
  if (CONTROL.test(name)) throw new FixInputError(`${what} must use letters and numbers only`);
  return name;
}

function choice<T extends string>(value: unknown, values: readonly T[], what: string): T | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !(values as readonly string[]).includes(value)) {
    throw new FixInputError(`${what} must be one of: ${values.join(', ')}`);
  }
  return value as T;
}

/**
 * Check the `ingredients` argument of `create_ingredients`, with the rules of
 * the New ingredient form (`createIngredientAction`): a lowercase name of 1
 * to 100 characters, a food group, how long it keeps, and, as in the grocery
 * review, how it is bought. Aliases are optional. Every name and alias is
 * used once across the call.
 */
export function parseNewIngredients(args: Args): NewIngredient[] {
  checkedKeys(args, ['ingredients'], 'argument');
  const made = oneList(args, 'ingredients').map((raw): NewIngredient => {
    const one = asObject(raw, 'ingredient');
    checkedKeys(one, ['name', 'food_group', 'shelf_life', 'buy_as', 'aliases'], 'ingredient field');
    const name = catalogName(one['name'], 'name');
    const rawAliases = one['aliases'];
    if (rawAliases !== undefined && !Array.isArray(rawAliases)) {
      throw new FixInputError('aliases must be a list');
    }
    if ((rawAliases?.length ?? 0) > EDIT_LIMITS.aliases) {
      throw new FixInputError(`give at most ${EDIT_LIMITS.aliases} aliases`);
    }
    const aliases = [...new Set((rawAliases ?? []).map((a) => catalogName(a, 'an alias')))];
    if (aliases.includes(name)) throw new FixInputError('an alias must differ from the name');
    return {
      name,
      foodGroup: choice(one['food_group'], FOOD_GROUP_VALUES, 'food_group'),
      shelfLife: choice(one['shelf_life'], SHELF_LIFE_VALUES, 'shelf_life'),
      buyAs: choice(one['buy_as'], BUY_AS_VALUES, 'buy_as'),
      aliases,
    };
  });
  const seen = new Set<string>();
  for (const word of made.flatMap((m) => [m.name, ...m.aliases])) {
    if (seen.has(word))
      throw new FixInputError(`"${word.slice(0, 40)}" is used twice in this call`);
    seen.add(word);
  }
  return made;
}

/** The argument of `create_catalog_ingredients`. */
export function newIngredientPayload(item: NewIngredient): Record<string, unknown> {
  return {
    name: item.name,
    ...(item.foodGroup === null ? {} : { food_group: item.foodGroup }),
    ...(item.shelfLife === null ? {} : { shelf_life_class: item.shelfLife }),
    ...(item.buyAs === null ? {} : { buy_as: item.buyAs }),
    aliases: item.aliases,
  };
}
