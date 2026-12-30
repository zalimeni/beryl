// GENERATED from packages/core/src/ingredients/parse.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

import { splitAlternative } from './alternatives.ts';
import { moveAmountFirst } from './amount-last.ts';
import { joinDescriptorCommas } from './commas.ts';
import { flagReasons } from './flag.ts';
import { readLabel } from './label.ts';
import {
  isCutWord,
  isParen,
  lower,
  readContainerSize,
  readDimension,
  readHyphenMeasure,
  readSpacedMeasure,
  readUnit,
  tokenize,
} from './measure.ts';
import { cleanLine, collapseSpace, dropParentheses } from './normalize.ts';
import { readAmount, type Amount, type Read } from './numbers.ts';
import { resolvePepper } from './pepper.ts';
import { takeLeadingNotes, takeParens, takeTrailingNotes, type Draft } from './notes.ts';
import { singularizePhrase } from './singular.ts';
import type { ParsedIngredient, PositionedIngredient } from './ingredient-types.ts';
import { getUnit, impliesOne, isContainerUnit, normalizeUnit, unitKind } from './units.ts';
import {
  APPROX_WORDS,
  SIZE_WORDS,
  UNIT_AFTER_ITEM,
  UNIT_MODIFIERS,
  UNIT_WORDS_THAT_ARE_ITEMS,
  VAGUE_PHRASES,
} from './words.ts';

/** "juice of 1 lemon": the note says what is used, and the item is the lemon. */
const PART_OF_PHRASE =
  /^(?:the\s+)?(zest and juice|juice and zest|zest|juice)\s+(?:of|from)\s+(.+)$/i;

/**
 * "butter or 3/4 cup oil" and "butter + 1 tbsp oil": a second option or a
 * second ingredient with its own amount. It goes to the note.
 */
const ALTERNATIVE_WITH_AMOUNT = /\s+(or|plus|\+)\s+(\d.*)$/i;

const HEADER_FOR = /^for (?:the )?[a-z ]+:?$/i;

const DASHES: ReadonlySet<string> = new Set(['-', '–', '—']);

/** "1/2 of a lemon": the article after "of" belongs to neither the amount nor the item. */
const ARTICLES: ReadonlySet<string> = new Set(['a', 'an']);

// Section headers ------------------------------------------------------------

/** The section name a header line introduces, or null when the line is not a header. */
function readHeader(raw: string): string | null {
  const text = collapseSpace(raw);
  if (/\d/.test(text) || text.includes(',')) return null;
  const isHeader = HEADER_FOR.test(text) || (text.endsWith(':') && text.split(' ').length <= 4);
  if (!isHeader) return null;
  const name = dropParentheses(text)
    .replace(/^for\s+(?:the\s+)?/i, '')
    .replace(/:$/, '');
  return collapseSpace(name).toLowerCase() || null;
}

// Commas -----------------------------------------------------------------------

/**
 * Split at the first comma that is not inside parentheses. A comma between
 * two describing words ("boneless, skinless chicken") is not a split point,
 * because an item name follows it. See `commas.ts`.
 */
function splitAtComma(text: string): [head: string, tail: string] {
  const joined = joinDescriptorCommas(text);
  let depth = 0;
  for (let at = 0; at < joined.length; at += 1) {
    const char = joined[at];
    if (char === '(') depth += 1;
    else if (char === ')') depth = Math.max(0, depth - 1);
    else if (char === ',' && depth === 0) return [joined.slice(0, at), joined.slice(at + 1).trim()];
  }
  return [joined, ''];
}

// The amount ----------------------------------------------------------------

/** True when a unit follows, after any other measure-describing words. */
function unitFollows(tokens: readonly string[], start: number): boolean {
  let i = start;
  while (UNIT_MODIFIERS.has(lower(tokens[i])) || SIZE_WORDS.has(lower(tokens[i]))) i += 1;
  return readUnit(tokens, i) !== null;
}

/** Skip what can sit between the quantity and the unit. */
function skipBeforeUnit(tokens: readonly string[], start: number, draft: Draft): number {
  let i = start;
  for (let moved = true; moved;) {
    moved = false;
    const word = lower(tokens[i]);
    if (isParen(tokens[i])) {
      i = takeParens(tokens, i, draft, 'before-unit');
      moved = true;
      continue;
    }
    if (APPROX_WORDS.has(word) || SIZE_WORDS.has(word)) {
      draft.notes.push(word);
      i += 1;
      moved = true;
      continue;
    }
    if (UNIT_MODIFIERS.has(word) && unitFollows(tokens, i + 1)) {
      draft.notes.push(word);
      i += 1;
      moved = true;
      continue;
    }
    const dimension = readDimension(tokens, i);
    if (dimension) {
      draft.notes.push(dimension.value);
      i = dimension.next;
      moved = true;
      continue;
    }
    const afterX = word === 'x' ? i + 1 : i;
    const size = readHyphenMeasure(tokens, afterX) ?? readSpacedMeasure(tokens, afterX);
    if (size) {
      draft.packageSize ??= { quantity: size.value.quantity, unit: size.value.unit };
      i = size.next;
      moved = true;
    }
  }
  return i;
}

/** Handle "plus 2 tbsp", "+ 2 tbsp", and "2 oz" after "1 lb". The second amount goes to the note. */
function takeCompoundAmount(tokens: readonly string[], start: number, draft: Draft): number {
  let i = start;
  if (['plus', '+'].includes(lower(tokens[i]))) i += 1;
  const second = readAmount(tokens, i);
  const unit = second ? readUnit(tokens, second.next) : null;
  if (!second || !unit) return start;
  draft.notes.push(tokens.slice(start, unit.next).join(' '));
  return unit.next;
}

/** What the start of a line gave: where reading goes on, and whether a unit may follow. */
interface Lead {
  next: number;
  /** An amount, a size, or a vague word was read, so a unit may follow. */
  unitMayFollow: boolean;
  /** The amount is vague ("a few"). No quantity is set. */
  vague: boolean;
}

function takeVague(tokens: readonly string[], start: number, draft: Draft): number | null {
  for (const phrase of VAGUE_PHRASES) {
    const matches = phrase.words.every((word, offset) => lower(tokens[start + offset]) === word);
    if (matches) {
      draft.notes.push(phrase.note);
      return start + phrase.words.length;
    }
  }
  return null;
}

/**
 * Read the start of the line: approximate words, a vague word, a container
 * size with no count, a length in place of an amount, or a plain amount.
 */
function readLead(
  tokens: readonly string[],
  start: number,
  result: ParsedIngredient,
  draft: Draft,
): Lead {
  let i = start;
  while (APPROX_WORDS.has(lower(tokens[i]))) draft.notes.push(tokens[i++] as string);
  // "small bunch of carrots": a size word and a unit, with no number. It is one unit.
  let afterSize = i;
  while (SIZE_WORDS.has(lower(tokens[afterSize]))) afterSize += 1;
  if (afterSize > i && readUnit(tokens, afterSize) !== null) {
    draft.notes.push(...tokens.slice(i, afterSize).map(lower));
    return { next: afterSize, unitMayFollow: true, vague: false };
  }
  // "(optional) 1 tbsp dill": a note before the amount.
  while (isParen(tokens[i]) && !/\d/.test(tokens[i] as string)) {
    i = takeParens(tokens, i, draft, 'item');
  }
  // "optional - chili flakes" and "Optional 1 tsp honey": the word is a note, not the item.
  if (lower(tokens[i]) === 'optional' && tokens[i + 1] !== undefined) {
    draft.notes.push('optional');
    i += DASHES.has(tokens[i + 1] as string) ? 2 : 1;
  }

  const vague = takeVague(tokens, i, draft);
  if (vague !== null) return { next: vague, unitMayFollow: true, vague: true };

  // "15 oz can black beans": one container, with its size.
  const size = readContainerSize(tokens, i);
  if (size) {
    draft.packageSize = { quantity: size.value.quantity, unit: size.value.unit };
    if (size.value.range) draft.notes.push(tokens.slice(i, size.next - 1).join(' '));
    result.quantity = 1;
    return { next: size.next, unitMayFollow: true, vague: false };
  }

  // "1-inch piece ginger" and "1.5 inch ginger": a length in place of an amount.
  const length = readDimension(tokens, i);
  if (length) {
    const unit = readUnit(tokens, length.next);
    if (unit && ['count', 'other'].includes(unitKind(unit.value) ?? '')) {
      draft.notes.push(length.value);
      return { next: length.next, unitMayFollow: true, vague: false };
    }
    if (!unit && !isCutWord(tokens[length.next])) {
      draft.notes.push(length.value);
      result.quantity = 1;
      result.unit = 'piece';
      return { next: length.next, unitMayFollow: false, vague: false };
    }
  }

  const amount: Read<Amount> | null = readAmount(tokens, i);
  if (amount) {
    result.quantity = amount.value.quantity;
    result.quantityMax = amount.value.quantityMax;
    return { next: amount.next, unitMayFollow: true, vague: false };
  }
  const smallAmount = impliesOne(readUnit(tokens, i)?.value);
  return { next: i, unitMayFollow: smallAmount, vague: false };
}

/** Read the unit and what follows it. Returns the new index. */
function readUnitPart(
  tokens: readonly string[],
  start: number,
  result: ParsedIngredient,
  draft: Draft,
  vague: boolean,
): number {
  let i = skipBeforeUnit(tokens, start, draft);
  const unit = readUnit(tokens, i);
  if (!unit) return i;
  result.unit = unit.value;
  draft.unitWord = tokens.slice(i, unit.next).join(' ');
  i = unit.next;
  if (result.quantity === null && !vague) result.quantity = 1;
  if (lower(tokens[i]) === 'each') draft.notes.push(tokens[i++] as string);
  // "1 tsp heaped cumin": a word that qualifies the measure, written after it.
  while (APPROX_WORDS.has(lower(tokens[i])) && tokens[i + 1] !== undefined) {
    draft.notes.push(lower(tokens[i++]));
  }
  // "1 cup or (240 ml) milk": "or" joins an equal amount, which the parentheses hold.
  if (lower(tokens[i]) === 'or' && isParen(tokens[i + 1])) i += 1;
  const container = getUnit(unit.value)?.container === true;
  i = takeParens(tokens, i, draft, container ? 'after-container' : 'after-unit');
  return takeCompoundAmount(tokens, i, draft);
}

// The item ------------------------------------------------------------------

function emptyResult(originalText: string): ParsedIngredient {
  return {
    originalText,
    isSectionHeader: false,
    section: null,
    quantity: null,
    quantityMax: null,
    unit: null,
    item: null,
    note: null,
    packageSize: null,
    needsReview: false,
    reviewReasons: [],
  };
}

function withReview(parsed: ParsedIngredient): ParsedIngredient {
  const reasons = flagReasons(parsed);
  return { ...parsed, reviewReasons: reasons, needsReview: reasons.length > 0 };
}

/** Clean the item text: strip stray punctuation, lowercase, singularize the last word. */
function finishItem(text: string): string | null {
  // "salt + pepper": a plus between two words is "and". A plus before a number is a second amount.
  const joined = text.replace(/\s\+\s+(?=[a-z])/gi, ' and ');
  const stripped = collapseSpace(joined.replace(/^[\s,;:*-]+|[\s,;:.*-]+$/g, ''));
  return stripped ? singularizePhrase(stripped.toLowerCase()) : null;
}

/** Read the item and the notes from the words that are left. Returns the item text. */
function readItemPart(tokens: readonly string[], start: number, draft: Draft): string {
  const atLineStart = start === 0;
  const words: string[] = [];
  for (const token of tokens.slice(start)) {
    if (isParen(token)) takeParens([token], 0, draft, 'item');
    else words.push(token);
  }
  let itemText = words.join(' ');
  const alternative = ALTERNATIVE_WITH_AMOUNT.exec(itemText);
  if (alternative) itemText = itemText.slice(0, alternative.index);
  itemText = takeTrailingNotes(itemText, draft);
  const choice = splitAlternative(itemText, { atLineStart });
  if (choice) {
    itemText = choice.item;
    draft.notes.push(choice.note);
  }
  if (alternative) draft.notes.push(`${lower(alternative[1])} ${alternative[2] as string}`);
  return itemText;
}

/**
 * "5 garlic cloves" and "3 thyme sprigs": the unit comes after the item. Move
 * it to the unit field. A leading "whole" then describes the pieces, so it goes
 * to the note.
 */
function takeTrailingUnit(itemText: string, result: ParsedIngredient, draft: Draft): string {
  if (result.unit !== null || result.quantity === null) return itemText;
  const words = itemText.split(' ').filter(Boolean);
  const last = words[words.length - 1];
  const unit = words.length < 2 ? null : normalizeUnit(last);
  const blockers = unit === null ? undefined : UNIT_AFTER_ITEM.get(unit);
  if (unit === null || blockers === undefined) return itemText;
  if (blockers.has(lower(words[words.length - 2]))) return itemText;
  result.unit = unit;
  const rest = words.slice(0, -1);
  if (rest.length > 1 && lower(rest[0]) === 'whole') draft.notes.push(lower(rest.shift()));
  return rest.join(' ');
}

/** "Cloves 3-4": the unit word is the only word, so it is the spice, not a unit. */
function unitWordAsItem(result: ParsedIngredient, draft: Draft): string | null {
  if (result.unit === null || !UNIT_WORDS_THAT_ARE_ITEMS.has(result.unit)) return null;
  result.unit = null;
  return draft.unitWord ?? null;
}

/** Read a line with no label into `result`, adding notes to `draft`. */
function readBody(text: string, result: ParsedIngredient, draft: Draft): void {
  let body = text;
  const part = PART_OF_PHRASE.exec(body);
  if (part) {
    draft.notes.push(lower(part[1]));
    body = part[2] as string;
  }

  const [head, tail] = splitAtComma(body);
  const tokens = tokenize(head);
  const lead = readLead(tokens, 0, result, draft);
  let i = lead.next;
  // "1/2 of a red onion" and "1/2 of a 15-ounce can beans": a part of one thing.
  const partOfOne =
    result.quantity !== null && lower(tokens[i]) === 'of' && ARTICLES.has(lower(tokens[i + 1]));
  if (partOfOne && tokens[i + 2] !== undefined) i += 2;
  if (lead.unitMayFollow) i = readUnitPart(tokens, i, result, draft, lead.vague);
  if (lower(tokens[i]) === 'of') i += 1;

  const keepForms = isContainerUnit(result.unit) || draft.packageSize !== null;
  i = takeLeadingNotes(tokens, i, draft, keepForms);
  const itemText = takeTrailingUnit(readItemPart(tokens, i, draft), result, draft);
  if (/[a-z0-9]/i.test(tail)) draft.notes.push(collapseSpace(tail.replace(/[()]/g, ' ')));

  result.item = finishItem(itemText);
  if (result.item === null) result.item = finishItem(unitWordAsItem(result, draft) ?? '');
  result.note = draft.notes.length ? draft.notes.join(', ') : null;
  result.packageSize = draft.packageSize;
}

/**
 * Parse one ingredient line. It never throws. It does not guess: a line it
 * cannot read well gets `needsReview` set and the reasons listed.
 */
export function parseIngredientLine(raw: string): ParsedIngredient {
  const result = emptyResult(raw);
  const header = readHeader(raw);
  if (header !== null) return { ...result, isSectionHeader: true, section: header };

  const text = moveAmountFirst(cleanLine(raw));
  const label = readLabel(text);
  if (label?.list) {
    // Several ingredients behind a label are not split. The flag rule flags the line.
    return withReview({ ...result, item: finishItem(label.name), note: label.rest });
  }
  const draft: Draft = { notes: label ? [label.name] : [], packageSize: null };
  readBody(label ? label.rest : text, result, draft);
  return withReview(resolvePepper(result));
}

/** Lines that name a whole-recipe heading rather than a section. */
const NON_SECTION_HEADERS: ReadonlySet<string> = new Set(['ingredients']);

/**
 * Parse a block of ingredient lines. Blank lines are dropped. A header line
 * such as "For the sauce:" sets `section` on the lines under it and is not
 * returned. Positions start at 0 and count ingredient lines only.
 */
export function parseIngredientBlock(text: string): PositionedIngredient[] {
  const lines: PositionedIngredient[] = [];
  let section: string | null = null;
  for (const line of text.split(/\r\n|\r|\n/)) {
    if (line.trim() === '') continue;
    const parsed = parseIngredientLine(line.trim());
    if (parsed.isSectionHeader) {
      section =
        parsed.section !== null && NON_SECTION_HEADERS.has(parsed.section) ? null : parsed.section;
      continue;
    }
    lines.push({ ...parsed, section, position: lines.length });
  }
  return lines;
}
