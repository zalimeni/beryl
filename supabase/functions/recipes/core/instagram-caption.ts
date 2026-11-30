// GENERATED from packages/core/src/recipe-import/instagram-caption.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// Read a recipe from the caption of a public Instagram post. Pure.
//
// The caption comes from the post page's meta tags (`og:description`, else
// `description`, else `og:title`). Instagram writes them as
//   `<n> likes, <n> comments - <user> on <date>: "<caption>". `
// and `<name> on Instagram: "<caption>"`. The caption is untrusted text: tags
// are stripped, hidden characters removed, and every field is capped.
//
// A caption holds a recipe when it has an ingredient list: two or more lines
// that parse as ingredients under an "Ingredients" heading, or three or more
// such lines in a row. A line parses as an ingredient when the ingredient
// parser finds an amount and an item, with no stray number or leftover words
// in the item. Steps are the lines after the list (after a "Method" heading
// when there is one).

import { parseIngredientLine } from './parse.ts';
import { decodeEntities, htmlToLines } from './html-text.ts';
import { LIMITS, limitList, truncateText } from './limits.ts';
import { splitSteps } from './split-steps.ts';

export interface InstagramCaption {
  text: string;
  /** The account name from the meta tag, when it gives one. */
  author: string | null;
}

export interface CaptionRecipe {
  title: string;
  ingredients: string[];
  steps: string[];
}

export type CaptionReading =
  | { kind: 'recipe'; recipe: CaptionRecipe }
  /** No ingredient list and no mention of a recipe. Not a failure. */
  | { kind: 'no-recipe' }
  /** The caption speaks of a recipe, but no ingredient list could be read. */
  | { kind: 'failed'; reason: 'recipe-not-parsed' }
  /** The post offers the recipe by comment or message, and has no ingredient list. */
  | { kind: 'failed'; reason: 'recipe-by-message' };

/** Characters of caption read, at most. Instagram allows 2,200. */
export const MAX_CAPTION_CHARS = 5000;
/** Characters of page read when looking for the meta tags. */
const MAX_PAGE_CHARS = 2 * 1024 * 1024;
const MAX_LINE_FOR_INGREDIENT = 150;
const FALLBACK_TITLE = 'Recipe from Instagram';

const META_TAG = /<meta\b[^<>]{0,40000}>/gi;
const ATTRIBUTE = /([a-zA-Z_:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const QUOTED_CAPTION = /^([^"]{0,300}?): "([\s\S]*)"\s*\.?\s*$/;
const AUTHOR = /\s-\s([A-Za-z0-9._]{1,30}) on [^:]{1,60}$/;

/** The meta tags of a page, by `property` or `name`, decoded once. First one wins. */
function metaTags(html: string): Map<string, string> {
  const tags = new Map<string, string>();
  for (const [tag] of html.slice(0, MAX_PAGE_CHARS).matchAll(META_TAG)) {
    const attributes = new Map<string, string>();
    for (const match of tag.matchAll(ATTRIBUTE)) {
      attributes.set((match[1] ?? '').toLowerCase(), match[2] ?? match[3] ?? '');
    }
    const key = attributes.get('property') ?? attributes.get('name');
    const content = attributes.get('content');
    if (key !== undefined && content !== undefined && !tags.has(key.toLowerCase())) {
      tags.set(key.toLowerCase(), decodeEntities(content));
    }
  }
  return tags;
}

/**
 * The caption of an Instagram post page, or null when the page has none in
 * the expected form (a login page, an error page, or a post with no caption).
 */
export function captionFromInstagramHtml(html: string): InstagramCaption | null {
  const tags = metaTags(html);
  for (const key of ['og:description', 'description', 'og:title']) {
    const content = tags.get(key);
    if (content === undefined) continue;
    const match = QUOTED_CAPTION.exec(content);
    const text = match?.[2]?.trim() ?? '';
    if (text === '') continue;
    const author = AUTHOR.exec(match?.[1] ?? '')?.[1] ?? null;
    return { text: truncateText(text, MAX_CAPTION_CHARS).text, author };
  }
  return null;
}

const INGREDIENTS_HEADING = new RegExp(
  '^(?:ingredients?|ingr[ée]dients?|ingredientes|zutaten|das brauchst du|shopping list|' +
    "what you(?:['’]ll)? need|(?:here(?:['’]s| is) )?everything you need|" +
    'grab the list of ingredients)\\b',
  'i',
);
const METHOD_HEADING =
  /^(?:method|directions|instructions|steps|preparation|how to make(?: it)?|to make)\b/i;
const NUMBERED_STEP = /^(?:step\s*)?\d{1,2}\s*[.):]\s+\S/i;
const RECIPE_HINT =
  /\b(?:recipes?|ingredients?|link in (?:my |the )?bio|method|directions|instructions)\b/i;
// "Comment recipe and I'll DM it", "recipe sent by message". Gaps are short and bounded.
const BY_MESSAGE =
  /\b(?:comment|dm|message|reply)\b[^\n]{0,60}\b(?:recipe|send|dm|link)\b|\b(?:recipe|link)\b[^\n]{0,60}\b(?:dms?|message|comments?)\b/i;
// A bullet, emoji, or other mark in front of a line. Digits and fraction signs stay.
const LEADING_MARKS = /^[^\p{L}\p{N}¼-¾⅐-⅞(]+/u;
const TAG_OR_MENTION = /[#@][\p{L}\p{N}_.]+/gu;

// Mathematical bold, italic, and script letters. Only these are normalized (NFKC):
// a whole-caption NFKC would turn "½" into "1⁄2" and break the amount.
const MATH_LETTERS = /[\u{1D400}-\u{1D7FF}]/gu;
// A bracket in front of a line: "[save/share!] sheet pan bowls".
const LEADING_BRACKET = /^[[【]([^\]】]{0,60})[\]】]\s*/u;
const PROMPT_WORDS = /\b(?:save|share|follow|recipe|comment|link|bio|below|like|tag|dm)\b/i;
// Markdown escapes ("\-", "\1.") and emphasis marks.
const MARKDOWN_ESCAPE = /\\(?=[-*_.()#>+![\]\d])/g;
const EMPHASIS = /\*+|__/g;

/** The caption with unicode bold and italic letters made plain. */
function plainLetters(text: string): string {
  return text.replace(MATH_LETTERS, (letter) => letter.normalize('NFKC'));
}

function unwrapBracket(line: string): string {
  const match = LEADING_BRACKET.exec(line);
  if (match === null) return line;
  const rest = line.slice(match[0].length);
  if (rest === '') return match[1] ?? '';
  return PROMPT_WORDS.test(match[1] ?? '') ? rest : `${match[1] ?? ''} ${rest}`;
}

/** Caption lines: plain text, no leading bullets or emoji, no blank or tag-only lines. */
function captionLines(caption: string): string[] {
  return htmlToLines(plainLetters(caption.slice(0, MAX_CAPTION_CHARS)))
    .map((line) => unwrapBracket(line.trim().replace(MARKDOWN_ESCAPE, '').replace(EMPHASIS, '')))
    .filter((line) => !isNoise(line))
    .map((line) => line.replace(LEADING_MARKS, '').trim())
    .filter((line) => line !== '');
}

/** True when a line reads as an ingredient: an amount and an item, nothing stray. */
export function looksLikeIngredient(line: string): boolean {
  if (line.length > MAX_LINE_FOR_INGREDIENT || NUMBERED_STEP.test(line)) return false;
  const parsed = parseIngredientLine(line);
  return (
    !parsed.isSectionHeader &&
    parsed.quantity !== null &&
    parsed.item !== null &&
    !parsed.reviewReasons.includes('digit-in-item') &&
    !parsed.reviewReasons.includes('leftover-words')
  );
}

/** A short line with no amount that reads as an item: "Salt", "Smoked paprika". */
function isPlainItem(line: string): boolean {
  return (
    line.length <= 40 &&
    line.split(/\s+/).length <= 5 &&
    !/[.!?:]$/.test(line) &&
    !/\d/.test(line) &&
    !isNoise(line) &&
    !isHeading(line, METHOD_HEADING)
  );
}

const isHeading = (line: string, pattern: RegExp) => line.length <= 40 && pattern.test(line);

/** A line with no words once tags, mentions, and links are taken out. */
function isNoise(line: string): boolean {
  const words = line.replace(TAG_OR_MENTION, '').replace(/https?:\/\/\S+/g, '');
  return (words.match(/\p{L}/gu) ?? []).length < 3;
}

interface Block {
  /** First line of the ingredient list. */
  start: number;
  /** One past the last line of the list. */
  end: number;
  /** Where the steps start. */
  stepsFrom: number;
  /** Line of an "Ingredients" heading, else `start`. Lines before it are the intro. */
  introEnd: number;
}

/** The list under an "Ingredients" heading, if it has two or more ingredient lines. */
function headedBlock(lines: readonly string[]): Block | null {
  const heading = lines.findIndex((line) => isHeading(line, INGREDIENTS_HEADING));
  if (heading < 0) return null;
  let end = heading + 1;
  while (end < lines.length) {
    const line = lines[end] ?? '';
    if (isHeading(line, METHOD_HEADING) || NUMBERED_STEP.test(line) || isNoise(line)) break;
    if (line.length > MAX_LINE_FOR_INGREDIENT) break;
    end += 1;
  }
  const listed = lines.slice(heading + 1, end);
  const count = listed.filter(looksLikeIngredient).length;
  // Under a known heading, lines with no amount ("Salt", "Smoked paprika") count too,
  // but one line with an amount is not enough on its own.
  const plain = listed.filter(isPlainItem).length;
  if (count < 2 && !(count >= 1 && count + plain >= 3)) return null;
  const method = isHeading(lines[end] ?? '', METHOD_HEADING) ? end + 1 : end;
  return { start: heading + 1, end, stepsFrom: method, introEnd: heading };
}

/** The longest run of ingredient lines (section headers and no-amount items allowed inside), if three or more. */
function runBlock(lines: readonly string[]): Block | null {
  let best: { start: number; end: number; count: number } | null = null;
  let start = -1;
  let count = 0;
  let last = -1;
  for (let index = 0; index <= lines.length; index += 1) {
    const line = lines[index];
    const ingredient = line !== undefined && looksLikeIngredient(line);
    const header = line !== undefined && count > 0 && parseIngredientLine(line).isSectionHeader;
    if (ingredient) {
      if (start < 0) start = index;
      count += 1;
      last = index;
    } else if (header) {
      last = index;
    } else if (!(line !== undefined && count > 0 && isPlainItem(line))) {
      if (count > (best?.count ?? 0)) best = { start, end: last + 1, count };
      start = -1;
      count = 0;
    }
  }
  if (best === null || best.count < 3) return null;
  const method = isHeading(lines[best.end] ?? '', METHOD_HEADING) ? best.end + 1 : best.end;
  return { start: best.start, end: best.end, stepsFrom: method, introEnd: best.start };
}

const EMOJI = new RegExp(
  [
    '\\p{Extended_Pictographic}',
    '[\\u{FE0F}]',
    '[\\u{200D}]',
    '[\\u{20E3}]',
    '[\\u{2190}-\\u{21FF}]',
    '[\\u{2B00}-\\u{2BFF}]',
    '[\\u{1F1E6}-\\u{1F1FF}]',
  ].join('|'),
  'gu',
);
const RECIPE_PHRASE =
  /\b(?:full\s+|easy\s+)?recipe\s+(?:is\s+)?(?:below|in\s+(?:the\s+|my\s+)?(?:caption|comments?|bio)(?:\s+below)?)\b[\s,.:!–—-]*/gi;
const NUTRITION_TAILS = [
  /\s*[-–—|,:(]?\s*\b\d[\d,.]*\s*(?:k?cals?|calories)\b.*$/i,
  /\s*[-–—|,:(]?\s*\b\d+(?:\.\d+)?\s*g\s+(?:protein|carbs?|fat|fib(?:re|er))\b.*$/i,
];
const SEPARATOR = /\s*[|—]\s*|\s+[~–-]\s+/;
const SERIES =
  /\b(?:series|collection|edition|season|diaries|challenge)\b|\b(?:ep(?:isode)?\.?|part|day|week|vol(?:ume)?\.?)\s*\d+/i;
const CALL_TO_ACTION =
  /\b(?:comment|dm me|follow|be sure to|don'?t forget|save (?:this|it|for)|share (?:this|with)|link in (?:my )?bio|tag (?:a|your)|subscribe|giveaway)\b/i;
const HOOK_START =
  /^(?:you (?:need|have to|must|won'?t)|this is|these are|try this|wait for it|pov|obsessed|trust me|stop|omg|wow|who knew|did you|i (?:can'?t|could|never|just|finally)|so good|my (?:go-?to|favou?rite))\b/i;
const QUESTION_VERBS = ['try', 'eat', 'make', 'cook', 'like', 'want', 'bake'].join('|');
const QUESTION_TRY = new RegExp(
  `^(?:would|will|do|did)\\s+you\\s+(?:${QUESTION_VERBS})\\s+(?:to\\s+(?:try|eat|make)\\s+)?(?:these|this|those|my|some|a|an)\\s+(.{3,60}?)\\s*\\??$`,
  'i',
);
const QUESTION_WORTH =
  /^(?:are|is|do|does|can|should|would|will)\s+(?:these|this|those)\s+(.{3,60}?)\s+(?:worth|really|actually|too|as good|good|healthy|better|legit|the best|any good)\b.*$/i;
const SMALL_WORDS = new Set(['a', 'and', 'in', 'of', 'on', 'the', 'with']);
const MAX_TITLE_CHARS = 80;
const MAX_TITLE_LINES = 8;

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const letterCount = (text: string) => (text.match(/\p{L}/gu) ?? []).length;
const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;
const trimEdges = (text: string) => text.replace(/^[\s,.:;!|~–—-]+|[\s:;,|~–—-]+$/g, '');

/** A line without tags, emoji, brackets, "recipe below" phrases, or a nutrition tail. */
function cleanTitleText(line: string): string {
  let text = line.slice(0, 300).replace(TAG_OR_MENTION, ' ').replace(EMOJI, ' ');
  text = text.replace(/\[[^\]]*\]/g, ' ').replace(RECIPE_PHRASE, ' ');
  for (const tail of NUTRITION_TAILS) text = text.replace(tail, '');
  return trimEdges(text.replace(/\s+/g, ' '));
}

function isAllCaps(text: string): boolean {
  const words = wordCount(text);
  return (
    text.length <= 60 &&
    words >= 2 &&
    words <= 9 &&
    letterCount(text) >= 6 &&
    text === text.toUpperCase()
  );
}

function titleCase(text: string): string {
  return text.replace(
    /(^|[\s/-])(\p{L}+)/gu,
    (_all, before: string, word: string, offset: number) => {
      // A short acronym with no vowel (BBQ, BLT) stays upper case.
      if (/^[^\P{L}AEIOUYaeiouy]{2,4}$/u.test(word) && word === word.toUpperCase()) {
        return before + word;
      }
      const lower = word.toLowerCase();
      return offset > 0 && SMALL_WORDS.has(lower) ? before + lower : before + capitalize(lower);
    },
  );
}

/** A part that is a serving, time, or nutrition label, not a dish name. */
const LABEL_PART = /^\d|\b(?:serves?|servings?|mins?|minutes?|hours?|hrs?|calories|kcal)\b/i;

/** A series label, hook, question, or call to action: not a dish name. */
function isNotDish(text: string, inParts: boolean): boolean {
  return (
    SERIES.test(text) ||
    CALL_TO_ACTION.test(text) ||
    HOOK_START.test(text) ||
    text.endsWith('?') ||
    (inParts && text.endsWith('!'))
  );
}

/** "Would you try these lasagna potato boats?" becomes "Lasagna potato boats". */
function dishFromQuestion(text: string): string | null {
  const match = QUESTION_TRY.exec(text) ?? QUESTION_WORTH.exec(text);
  const dish = match?.[1]?.trim() ?? '';
  return dish === '' ? null : capitalize(dish);
}

/** The dish name a line offers, or null when it is a hook, series label, or call to action. */
function readTitleLine(text: string): { title: string; bonus: number } | null {
  if (letterCount(text) < 3) return null;
  const asked = dishFromQuestion(text);
  if (asked !== null) return { title: asked, bonus: 2 };
  const parts = text.split(SEPARATOR).filter((part) => part.trim() !== '');
  if (parts.length > 1) {
    const good = parts
      .map((part) => trimEdges(part).replace(/\.$/, ''))
      .filter(
        (part) =>
          part !== '' && letterCount(part) >= 3 && !LABEL_PART.test(part) && !isNotDish(part, true),
      );
    const last = good[good.length - 1];
    const dropped = good.length < parts.length;
    if (last !== undefined && (dropped || /\|/.test(text))) return { title: last, bonus: 2 };
    if (last === undefined) return null;
  }
  return isNotDish(text, false) ? null : { title: text, bonus: 0 };
}

function fitTitle(title: string): string {
  const sentence = /^(.{10,}?[.!?])\s/.exec(title);
  const short = title.length > MAX_TITLE_CHARS && sentence?.[1] !== undefined ? sentence[1] : title;
  return truncateText(short, Math.min(MAX_TITLE_CHARS, LIMITS.title)).text;
}

/**
 * A short dish name from the intro lines, best first: the first line that is
 * not a hook, question, series label, or call to action, with tags, emoji,
 * brackets, "recipe below" phrases, and nutrition tails removed. The text after
 * a "|" or a dash wins when the part before is a series or hook. A short
 * ALL-CAPS line just before the ingredients is the real name and wins. When no
 * line is usable, the first line is cut at its first sentence.
 */
function titleFrom(lines: readonly string[], postTitle: string | null): string {
  const own = postTitle?.trim() ?? '';
  if (own !== '') return truncateText(own, LIMITS.title).text;
  const candidates = lines.slice(0, MAX_TITLE_LINES);
  const lastIndex = lines.length - 1;
  if (lastIndex >= MAX_TITLE_LINES) candidates.push(lines[lastIndex] ?? '');
  let best: { title: string; score: number } | null = null;
  candidates.forEach((line, position) => {
    const index = position < MAX_TITLE_LINES ? position : lastIndex;
    const text = cleanTitleText(line);
    const read = readTitleLine(text);
    if (read === null) return;
    const caps = isAllCaps(read.title);
    const wordy = wordCount(read.title) > 12 ? 3 : 0;
    const score = 10 - Math.min(index, MAX_TITLE_LINES) + read.bonus - wordy;
    const total = score + (caps && index === lastIndex ? 6 : 0);
    if (best === null || total > best.score) {
      best = { title: caps ? titleCase(read.title) : read.title, score: total };
    }
  });
  const picked = best as { title: string; score: number } | null;
  if (picked !== null) return fitTitle(picked.title);
  for (const line of lines) {
    const text = cleanTitleText(line);
    if (letterCount(text) >= 3) return fitTitle(text.replace(/[:\s]+$/, ''));
  }
  return FALLBACK_TITLE;
}

/**
 * Read a recipe from a caption. `postTitle` is the post's own title, when the
 * source has one. The caption's first line is used otherwise.
 */
export function captionToRecipe(caption: string, postTitle: string | null = null): CaptionReading {
  const plain = plainLetters(caption.slice(0, MAX_CAPTION_CHARS));
  const lines = captionLines(plain);
  const block = headedBlock(lines) ?? runBlock(lines);
  if (block === null) {
    if (RECIPE_HINT.test(plain) && BY_MESSAGE.test(plain)) {
      return { kind: 'failed', reason: 'recipe-by-message' };
    }
    return RECIPE_HINT.test(plain)
      ? { kind: 'failed', reason: 'recipe-not-parsed' }
      : { kind: 'no-recipe' };
  }
  const ingredients = limitList(
    lines.slice(block.start, block.end),
    LIMITS.ingredientLines,
    LIMITS.ingredientLine,
  ).items;
  const stepLines = lines
    .slice(block.stepsFrom)
    .filter((line) => !isNoise(line) && !isHeading(line, METHOD_HEADING));
  const steps = limitList(splitSteps(stepLines.join('\n')), LIMITS.steps, LIMITS.step).items;
  return {
    kind: 'recipe',
    recipe: { title: titleFrom(lines.slice(0, block.introEnd), postTitle), ingredients, steps },
  };
}

const LINK = /https?:\/\/[^\s<>"'\u00a0]{1,2000}/gi;
const MAX_LINKS = 20;
const MAX_LINK_CHARS = 2048;

const isInstagramHost = (host: string) =>
  host === 'instagram.com' || host.endsWith('.instagram.com') || host === 'instagr.am';

/**
 * The http(s) links in a caption that are not Instagram links, in order, each
 * once (a fragment does not make a new link). Trailing punctuation is not part
 * of a link. A link that does not parse is dropped. The caption is untrusted:
 * the links are only candidates, and the caller fetches one through the URL
 * import guard.
 */
export function findCaptionLinks(caption: string): string[] {
  const found = new Map<string, string>();
  for (const [raw] of caption.slice(0, MAX_CAPTION_CHARS).matchAll(LINK)) {
    let url: URL;
    try {
      url = new URL(raw.replace(/[.,;:!?)\]}]+$/, ''));
    } catch {
      continue;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    if (host === '' || isInstagramHost(host) || url.href.length > MAX_LINK_CHARS) continue;
    const bare = new URL(url.href);
    bare.hash = '';
    if (!found.has(bare.href)) found.set(bare.href, url.href);
    if (found.size >= MAX_LINKS) break;
  }
  return [...found.values()];
}
