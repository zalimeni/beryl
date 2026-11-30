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

const INGREDIENTS_HEADING = /^ingredients?\b/i;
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

/** Caption lines: plain text, no leading bullets or emoji, no blank or tag-only lines. */
function captionLines(caption: string): string[] {
  return htmlToLines(caption.slice(0, MAX_CAPTION_CHARS))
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
  const count = lines.slice(heading + 1, end).filter(looksLikeIngredient).length;
  if (count < 2) return null;
  const method = isHeading(lines[end] ?? '', METHOD_HEADING) ? end + 1 : end;
  return { start: heading + 1, end, stepsFrom: method, introEnd: heading };
}

/** The longest run of ingredient lines (section headers allowed inside), if three or more. */
function runBlock(lines: readonly string[]): Block | null {
  let best: { start: number; end: number; count: number } | null = null;
  let start = -1;
  let count = 0;
  for (let index = 0; index <= lines.length; index += 1) {
    const line = lines[index];
    const ingredient = line !== undefined && looksLikeIngredient(line);
    const header = line !== undefined && count > 0 && parseIngredientLine(line).isSectionHeader;
    if (ingredient) {
      if (start < 0) start = index;
      count += 1;
    } else if (!header) {
      if (count > (best?.count ?? 0)) best = { start, end: index, count };
      start = -1;
      count = 0;
    }
  }
  if (best === null || best.count < 3) return null;
  const method = isHeading(lines[best.end] ?? '', METHOD_HEADING) ? best.end + 1 : best.end;
  return { start: best.start, end: best.end, stepsFrom: method, introEnd: best.start };
}

/** A short title from the first intro line, without tags, mentions, or a trailing colon. */
function titleFrom(lines: readonly string[], postTitle: string | null): string {
  const own = postTitle?.trim() ?? '';
  if (own !== '') return truncateText(own, LIMITS.title).text;
  for (const line of lines) {
    if (isNoise(line)) continue;
    let title = line.replace(TAG_OR_MENTION, '').replace(/\s+/g, ' ').trim();
    const sentence = /^(.{10,}?[.!?])\s/.exec(title);
    if (title.length > 80 && sentence?.[1] !== undefined) title = sentence[1];
    title = title.replace(/[:\s]+$/, '');
    if (title !== '') return truncateText(title, LIMITS.title).text;
  }
  return FALLBACK_TITLE;
}

/**
 * Read a recipe from a caption. `postTitle` is the post's own title, when the
 * source has one. The caption's first line is used otherwise.
 */
export function captionToRecipe(caption: string, postTitle: string | null = null): CaptionReading {
  const lines = captionLines(caption);
  const block = headedBlock(lines) ?? runBlock(lines);
  if (block === null) {
    if (RECIPE_HINT.test(caption) && BY_MESSAGE.test(caption)) {
      return { kind: 'failed', reason: 'recipe-by-message' };
    }
    return RECIPE_HINT.test(caption)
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
