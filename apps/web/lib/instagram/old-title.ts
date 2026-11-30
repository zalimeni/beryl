// FROZEN. The title an Instagram caption gave before #508, kept so "Re-read
// titles" can tell a title the import picked (and nobody changed) from one a
// person typed. Do not change this file when the caption reader changes: it
// must keep returning what the old reader returned. It is a copy of
// `titleFrom`, `captionLines`, and the block finders in
// `packages/core/src/recipe-import/instagram-caption.ts` as they were on main
// on 29 Nov 2026. Only the ingredient parser is shared with the reader
// through `looksLikeIngredient` and `parseIngredientLine`.

import {
  htmlToLines,
  looksLikeIngredient,
  MAX_CAPTION_CHARS,
  parseIngredientLine,
  RECIPE_IMPORT_LIMITS,
} from '@beryl/core';

const TITLE_MAX = RECIPE_IMPORT_LIMITS.title;
const FALLBACK_TITLE = 'Recipe from Instagram';

const INGREDIENTS_HEADING = /^ingredients?\b/i;
const METHOD_HEADING =
  /^(?:method|directions|instructions|steps|preparation|how to make(?: it)?|to make)\b/i;
const NUMBERED_STEP = /^(?:step\s*)?\d{1,2}\s*[.):]\s+\S/i;
const MAX_LINE_FOR_INGREDIENT = 150;
// A bullet, emoji, or other mark in front of a line. Digits and fraction signs stay.
const LEADING_MARKS = /^[^\p{L}\p{N}¼-¾⅐-⅞(]+/u;
const TAG_OR_MENTION = /[#@][\p{L}\p{N}_.]+/gu;

/** Cut to `max` UTF-16 units without splitting a surrogate pair. */
function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  let end = max;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return text.slice(0, end).trimEnd();
}

/** A line with no words once tags, mentions, and links are taken out. */
function isNoise(line: string): boolean {
  const words = line.replace(TAG_OR_MENTION, '').replace(/https?:\/\/\S+/g, '');
  return (words.match(/\p{L}/gu) ?? []).length < 3;
}

const isHeading = (line: string, pattern: RegExp) => line.length <= 40 && pattern.test(line);

function captionLines(caption: string): string[] {
  return htmlToLines(caption.slice(0, MAX_CAPTION_CHARS))
    .filter((line) => !isNoise(line))
    .map((line) => line.replace(LEADING_MARKS, '').trim())
    .filter((line) => line !== '');
}

/** Where the intro ends: the line of the first ingredient list, or null when there is none. */
function introEndOf(lines: readonly string[]): number | null {
  // The list under an "Ingredients" heading, if it has two or more ingredient lines.
  const heading = lines.findIndex((line) => isHeading(line, INGREDIENTS_HEADING));
  if (heading >= 0) {
    let end = heading + 1;
    while (end < lines.length) {
      const line = lines[end] ?? '';
      if (isHeading(line, METHOD_HEADING) || NUMBERED_STEP.test(line) || isNoise(line)) break;
      if (line.length > MAX_LINE_FOR_INGREDIENT) break;
      end += 1;
    }
    if (lines.slice(heading + 1, end).filter(looksLikeIngredient).length >= 2) return heading;
  }
  // The longest run of ingredient lines (section headers allowed inside), if three or more.
  let best: { start: number; count: number } | null = null;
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
      if (count > (best?.count ?? 0)) best = { start, count };
      start = -1;
      count = 0;
    }
  }
  return best !== null && best.count >= 3 ? best.start : null;
}

function titleFrom(lines: readonly string[]): string {
  for (const line of lines) {
    if (isNoise(line)) continue;
    let title = line.replace(TAG_OR_MENTION, '').replace(/\s+/g, ' ').trim();
    const sentence = /^(.{10,}?[.!?])\s/.exec(title);
    if (title.length > 80 && sentence?.[1] !== undefined) title = sentence[1];
    title = title.replace(/[:\s]+$/, '');
    if (title !== '') return truncate(title, TITLE_MAX);
  }
  return FALLBACK_TITLE;
}

/**
 * The title the old reader gave a caption, or null when the old reader found
 * no recipe in it (so it never made a title from it).
 */
export function oldCaptionTitle(caption: string): string | null {
  const lines = captionLines(caption);
  const introEnd = introEndOf(lines);
  return introEnd === null ? null : titleFrom(lines.slice(0, introEnd));
}
