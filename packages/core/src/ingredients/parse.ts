import { flagReasons } from './flag';
import { cleanLine, collapseSpace } from './normalize';
import {
  isDecimal,
  isInteger,
  parseNumberToken,
  readAmount,
  readNumber,
  type Amount,
  type Read,
} from './numbers';
import { singularizePhrase } from './singular';
import type { PackageSize, ParsedIngredient, PositionedIngredient } from './types';
import { getUnit, impliesOne, isContainerUnit, normalizeUnit, unitKind } from './units';

/** Words that say "about this much". They go to the note. */
const APPROX_WORDS: ReadonlySet<string> = new Set([
  'about',
  'approximately',
  'approx',
  'roughly',
  'scant',
  'heaping',
  'heaped',
  'generous',
  'around',
  '~',
]);

/** Size words. By decision they go to the note, not the item. */
const SIZE_WORDS: ReadonlySet<string> = new Set([
  'small',
  'medium',
  'large',
  'jumbo',
  'extra-large',
]);

/** Adverbs that sit in front of a preparation word ("finely chopped"). */
const ADVERBS: ReadonlySet<string> = new Set([
  'finely',
  'freshly',
  'coarsely',
  'thinly',
  'thickly',
  'roughly',
  'lightly',
  'loosely',
]);

/**
 * Preparation words and descriptors that go to the note when they lead the
 * item ("2 cups chopped onion"). Words that describe the product itself
 * ("fresh", "frozen", "ground", "crushed") stay in the item.
 */
const NOTE_WORDS: ReadonlySet<string> = new Set([
  'chopped',
  'minced',
  'diced',
  'sliced',
  'grated',
  'shredded',
  'melted',
  'softened',
  'drained',
  'rinsed',
  'peeled',
  'cubed',
  'crumbled',
  'beaten',
  'divided',
  'thawed',
  'toasted',
  'trimmed',
  'halved',
  'quartered',
  'mashed',
  'packed',
  'sifted',
  'chilled',
  'cooked',
  'cooled',
  'ripe',
  'juiced',
  'squeezed',
  'zested',
  'seeded',
  'pitted',
  'cored',
  'stemmed',
  'deveined',
  'boneless',
  'skinless',
  'bone-in',
  'skin-on',
]);

/** Words for an amount with no number. They go to the note, and the quantity stays empty. */
const VAGUE_AMOUNT_WORDS: ReadonlySet<string> = new Set(['few', 'several', 'some']);

/** "juice of 1 lemon": the note says what is used, and the item is the lemon. */
const PART_OF_PHRASE =
  /^(?:the\s+)?(zest and juice|juice and zest|zest|juice)\s+(?:of|from)\s+(.+)$/i;

/** A trailing phrase that belongs to the note. */
const TRAILING_NOTE = /\s+(to taste|for [a-z ]+|optional|plus (?:more|extra)(?: [a-z ]+)?)$/i;

const HEADER_FOR = /^for (?:the )?[a-z ]+:?$/i;

const DIMENSION_UNITS: ReadonlySet<string> = new Set(['inch', 'inches', 'cm', 'mm']);

const lower = (token: string | undefined): string => token?.toLowerCase() ?? '';

// Section headers ------------------------------------------------------------

/** The section name a header line introduces, or null when the line is not a header. */
function readHeader(raw: string): string | null {
  const text = collapseSpace(raw);
  if (/\d/.test(text) || text.includes(',')) return null;
  const isHeader = HEADER_FOR.test(text) || (text.endsWith(':') && text.split(' ').length <= 4);
  if (!isHeader) return null;
  const name = text
    .replace(/\([^)]*\)/g, ' ')
    .replace(/^for\s+(?:the\s+)?/i, '')
    .replace(/:$/, '');
  return collapseSpace(name).toLowerCase() || null;
}

// Tokens and commas -----------------------------------------------------------

/**
 * Split at the first comma that is not inside parentheses. A comma between
 * two leading descriptors ("boneless, skinless chicken") is not a split point,
 * because an item name follows it.
 */
function splitAtComma(text: string): [head: string, tail: string] {
  let depth = 0;
  const joined: number[] = [];
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at];
    if (char === '(') depth += 1;
    else if (char === ')') depth = Math.max(0, depth - 1);
    else if (char === ',' && depth === 0) {
      if (joinsDescriptors(text, at)) {
        joined.push(at);
        continue;
      }
      const head = [...text.slice(0, at)].map((c, i) => (joined.includes(i) ? ' ' : c)).join('');
      return [head, text.slice(at + 1).trim()];
    }
  }
  return [[...text].map((c, i) => (joined.includes(i) ? ' ' : c)).join(''), ''];
}

const isLeadingNote = (word: string): boolean =>
  NOTE_WORDS.has(lower(word)) || SIZE_WORDS.has(lower(word));

function joinsDescriptors(text: string, commaAt: number): boolean {
  const before = text.slice(0, commaAt).trim().split(' ').pop() ?? '';
  const after = text
    .slice(commaAt + 1)
    .trim()
    .split(' ');
  const [first, ...rest] = after;
  if (!isLeadingNote(before) || !isLeadingNote(lower(first).replace(/,$/, ''))) return false;
  return rest.some((word) => word !== '' && !isLeadingNote(word));
}

/** Split into words, keeping a parenthetical group as one token. */
function tokenize(text: string): string[] {
  return text.match(/\([^)]*\)?|[^\s(]+/g) ?? [];
}

const isParen = (token: string | undefined): token is string => token?.startsWith('(') === true;

// Measures --------------------------------------------------------------------

/** Read "14 oz", "14-ounce", "about 200 g", or "15 oz each" as a weight or volume. */
function parseMeasure(text: string): PackageSize | null {
  const cleaned = lower(text)
    .replace(/^(?:about|approximately|approx\.?|roughly|around)\s+/, '')
    .replace(/\s+each$/, '')
    .replace(/^(\d[\d./]*)-(?=[a-z])/, '$1 ');
  const tokens = cleaned.split(' ');
  const number = readNumber(tokens, 0);
  if (!number || !/^[\d.]/.test(tokens[0] ?? '')) return null;
  const unit = normalizeUnit(tokens.slice(number.next).join(' '));
  const kind = unitKind(unit);
  if (!unit || (kind !== 'weight' && kind !== 'volume')) return null;
  return { quantity: number.value, unit };
}

/** A size with a hyphen, such as "15-ounce" or "14-oz.". */
function readHyphenMeasure(tokens: readonly string[], i: number): Read<PackageSize> | null {
  const token = tokens[i] ?? '';
  if (!/^\d[\d./]*-[a-z.]+$/i.test(token)) return null;
  const value = parseMeasure(token);
  return value ? { value, next: i + 1 } : null;
}

/** A size written as two words, such as "400 g", when a container word follows. */
function readSpacedMeasure(tokens: readonly string[], i: number): Read<PackageSize> | null {
  const number = tokens[i] ?? '';
  if (!isInteger(number) && !isDecimal(number)) return null;
  for (const length of [2, 1]) {
    const unitText = tokens.slice(i + 1, i + 1 + length).join(' ');
    const unit = normalizeUnit(unitText);
    const next = i + 1 + length;
    if (unit && isContainerUnit(normalizeUnit(tokens[next]))) {
      const value = parseMeasure(`${number} ${unitText}`);
      if (value) return { value, next };
    }
  }
  return null;
}

/** A size such as "(2 inches)": a number and "inch" or "cm". Returns the text for the note. */
function readDimension(tokens: readonly string[], i: number): Read<string> | null {
  const token = tokens[i] ?? '';
  if (/^\d[\d./]*-(?:inch|inches|cm|mm)$/i.test(token)) return { value: token, next: i + 1 };
  const next = lower(tokens[i + 1]);
  if (parseNumberToken(token) !== null && DIMENSION_UNITS.has(next)) {
    return { value: `${token} ${next}`, next: i + 2 };
  }
  return null;
}

// The parser ------------------------------------------------------------------

interface Draft {
  notes: string[];
  packageSize: PackageSize | null;
}

/**
 * Read consecutive parenthetical groups. A group without digits is a note.
 * A group that holds a size is the package size when `allowPackage` is true,
 * and is dropped otherwise (it is an equivalent amount such as "(240 ml)").
 */
function takeParens(
  tokens: readonly string[],
  start: number,
  draft: Draft,
  allowPackage: boolean,
): number {
  let i = start;
  while (isParen(tokens[i])) {
    const inner = (tokens[i] as string).replace(/^\(/, '').replace(/\)$/, '').trim();
    if (!/\d/.test(inner)) {
      if (inner) draft.notes.push(inner);
    } else if (allowPackage && draft.packageSize === null) {
      draft.packageSize = parseMeasure(inner);
    }
    i += 1;
  }
  return i;
}

/** Skip what can sit between the quantity and the unit. */
function skipBeforeUnit(tokens: readonly string[], start: number, draft: Draft): number {
  let i = start;
  for (let moved = true; moved;) {
    moved = false;
    const word = lower(tokens[i]);
    if (isParen(tokens[i])) {
      i = takeParens(tokens, i, draft, true);
      moved = true;
      continue;
    }
    if (APPROX_WORDS.has(word) || SIZE_WORDS.has(word)) {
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
      draft.packageSize ??= size.value;
      i = size.next;
      moved = true;
    }
  }
  return i;
}

/** Read a unit at `tokens[i]`. Tries a two-word unit ("fl oz") first. */
function readUnit(tokens: readonly string[], i: number): Read<string> | null {
  const token = tokens[i];
  if (token === undefined || isParen(token)) return null;
  const two = tokens[i + 1] === undefined ? null : normalizeUnit(`${token} ${tokens[i + 1]}`);
  if (two) return { value: two, next: i + 2 };
  const one = normalizeUnit(token);
  return one ? { value: one, next: i + 1 } : null;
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

/** Move leading size and preparation words into the note. Returns the new index. */
function takeLeadingNotes(tokens: readonly string[], start: number, draft: Draft): number {
  let i = start;
  for (;;) {
    const word = lower(tokens[i]);
    const next = lower(tokens[i + 1]);
    if (SIZE_WORDS.has(word) || NOTE_WORDS.has(word)) {
      draft.notes.push(word);
      i += 1;
    } else if (ADVERBS.has(word) && NOTE_WORDS.has(next)) {
      draft.notes.push(`${word} ${next}`);
      i += 2;
    } else if (word === 'and' && i > start && (NOTE_WORDS.has(next) || ADVERBS.has(next))) {
      // "peeled and diced": keep the pair together in the note.
      const last = draft.notes.pop() ?? '';
      draft.notes.push(`${last} and ${next}`);
      i += 2;
    } else {
      return i;
    }
  }
}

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
  const stripped = collapseSpace(text.replace(/^[\s,;:-]+|[\s,;:.-]+$/g, ''));
  return stripped ? singularizePhrase(stripped.toLowerCase()) : null;
}

/**
 * Parse one ingredient line. It never throws. It does not guess: a line it
 * cannot read well gets `needsReview` set and the reasons listed.
 */
export function parseIngredientLine(raw: string): ParsedIngredient {
  const result = emptyResult(raw);
  const header = readHeader(raw);
  if (header !== null) return { ...result, isSectionHeader: true, section: header };

  let text = cleanLine(raw);
  const draft: Draft = { notes: [], packageSize: null };
  const part = PART_OF_PHRASE.exec(text);
  if (part) {
    draft.notes.push(lower(part[1]));
    text = part[2] as string;
  }

  const [head, tail] = splitAtComma(text);
  const tokens = tokenize(head);
  let i = 0;

  while (APPROX_WORDS.has(lower(tokens[i]))) draft.notes.push(tokens[i++] as string);

  let vague = false;
  if (lower(tokens[i]) === 'a' && lower(tokens[i + 1]) === 'few') {
    draft.notes.push('a few');
    i += 2;
    vague = true;
  } else if (VAGUE_AMOUNT_WORDS.has(lower(tokens[i]))) {
    draft.notes.push(lower(tokens[i]));
    i += 1;
    vague = true;
  }

  // "1-inch piece ginger" has no amount: the size is a note and the amount is one piece.
  const leadingSize = readDimension(tokens, i);
  const sizeBeforeUnit =
    leadingSize !== null && unitKind(readUnit(tokens, leadingSize.next)?.value) === 'count';
  if (sizeBeforeUnit) {
    draft.notes.push(leadingSize.value);
    i = leadingSize.next;
  }

  const amount: Read<Amount> | null = sizeBeforeUnit || vague ? null : readAmount(tokens, i);
  if (amount) {
    result.quantity = amount.value.quantity;
    result.quantityMax = amount.value.quantityMax;
    i = amount.next;
  }

  const smallAmount = impliesOne(readUnit(tokens, i)?.value);
  if (amount || sizeBeforeUnit || vague || smallAmount) {
    i = skipBeforeUnit(tokens, i, draft);
    const unit = readUnit(tokens, i);
    if (unit) {
      result.unit = unit.value;
      i = unit.next;
      if (result.quantity === null && !vague) result.quantity = 1;
      if (lower(tokens[i]) === 'each') draft.notes.push(tokens[i++] as string);
      i = takeParens(tokens, i, draft, getUnit(unit.value)?.container === true);
      i = takeCompoundAmount(tokens, i, draft);
    }
  }
  if (lower(tokens[i]) === 'of') i += 1;

  i = takeLeadingNotes(tokens, i, draft);

  // What is left is the item. Parenthetical groups in it become notes.
  const words: string[] = [];
  for (const token of tokens.slice(i)) {
    if (isParen(token)) takeParens([token], 0, draft, false);
    else words.push(token);
  }
  let itemText = words.join(' ');
  const trailing = TRAILING_NOTE.exec(itemText);
  if (trailing) {
    draft.notes.push(trailing[1] as string);
    itemText = itemText.slice(0, trailing.index);
  }
  if (/[a-z0-9]/i.test(tail)) draft.notes.push(tail);

  result.item = finishItem(itemText);
  result.note = draft.notes.length ? draft.notes.join(', ') : null;
  result.packageSize = draft.packageSize;
  return withReview(result);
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
