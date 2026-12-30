// GENERATED from packages/core/src/ingredients/component.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

import { dropParentheses } from './normalize.ts';
import { singularizePhrase } from './singular.ts';
import { normalizeUnit } from './units.ts';

/**
 * Ingredient lines that name a part of the same recipe: "all of the sauce",
 * "1 portion of the dressing from above", "pastry (see below)". Nothing
 * there is bought, so the grocery review leaves them out. Pure.
 *
 * A line counts only when it refers to a part of this recipe: a section
 * heading ("For the sauce"), or the title of a component recipe that the
 * method names. A heading needs a signal that the line is a reference: a
 * "the" in front, a "from above" or "(see below)" behind, "reserved" or
 * "prepared" in front, or a trailing "ingredients" or "mixture" ("sauce
 * ingredients"). A component recipe title may also be named bare ("1 portion
 * chimichurri"), but never after a unit. "1 jar pasta sauce" is no reference,
 * so it is still bought.
 */

/** What a recipe offers as parts. Build it with `componentParts`. */
export interface ComponentParts {
  /** Normalised name to the name as the recipe gives it. */
  readonly names: ReadonlyMap<string, string>;
  /** Normalised titles of component recipes the method mentions. */
  readonly titles: ReadonlyMap<string, string>;
}

export const NO_PARTS: ComponentParts = { names: new Map(), titles: new Map() };

/** Lowercase, no punctuation, no leading article, singular. */
function normalizePart(text: string): string {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  while (words.length > 1 && LEADERS.has(words[0] as string)) words.shift();
  return singularizePhrase(words.join(' '));
}

/** Words that stand in front of a part's name and say "the one made here". */
const LEADERS: ReadonlySet<string> = new Set([
  'the',
  'your',
  'reserved',
  'prepared',
  'leftover',
  'remaining',
  'made',
  'for',
]);

/** Words in front of the name that carry an amount, not the name. */
const AMOUNT_WORDS: ReadonlySet<string> = new Set([
  'all',
  'of',
  'some',
  'half',
  'quarter',
  'a',
  'an',
  'one',
  'two',
  'three',
  'four',
  'portion',
  'portions',
  'batch',
  'batches',
  'serving',
  'servings',
  'little',
  'bit',
  'splash',
  'drizzle',
  'rest',
  'about',
  'roughly',
  'approximately',
  'x',
]);

/** "from above", "(see below)", ", see recipe". Anchored at the end. */
const TRAILING_MARKER =
  /[\s,(-]*\(?\s*(?:(?:from|see|as|made|prepared|listed|given|in)\s+)?(?:the\s+)?(?:above|below|earlier|recipe|method|steps?)\s*\)?\s*$/i;

/**
 * "sauce ingredients", "the sauce mixture": a trailing word that says "the parts made here".
 * Stripped only when the whole words found nothing, so a heading such as "Dry ingredients"
 * still matches as written. It counts with or without a leader, since nobody buys "sauce
 * ingredients" or "cake mixture". Bare "mix" is no marker: it is a real product word ("cake
 * mix", "trail mix"), so "mix" needs a leader and a heading of its own ("the spice mix").
 */
const TRAILING_PARTS = /\s+(mixture|ingredients)\s*$/;

/** "the above" with nothing else: the part listed just before this line. */
const ABOVE = /\babove\s*\)?\s*$/;

const NUMERIC = /^[\d./½¼¾⅓⅔-]+$/;

/**
 * Build the parts of one recipe.
 *
 * - `sectionNames`: the `section` of each ingredient line ("sauce").
 * - `steps`: the method text, one entry per step.
 * - `componentTitles`: titles of recipes with the course `component`.
 *   One counts only when a step names it.
 */
export function componentParts(input: {
  sectionNames: readonly (string | null)[];
  steps?: readonly string[];
  componentTitles?: readonly string[];
}): ComponentParts {
  const names = new Map<string, string>();
  for (const section of input.sectionNames) {
    if (!section) continue;
    const key = normalizePart(section);
    if (key) names.set(key, section);
  }
  const titles = new Map<string, string>();
  const method = ` ${normalizePart((input.steps ?? []).join(' '))} `;
  const methodWords = ` ${(input.steps ?? [])
    .join(' ')
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')} `;
  for (const title of input.componentTitles ?? []) {
    const key = normalizePart(title);
    if (!key) continue;
    const plain = ` ${title
      .toLowerCase()
      .replace(/[^a-z0-9\s'-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()} `;
    if (method.includes(` ${key} `) || methodWords.replace(/\s+/g, ' ').includes(plain)) {
      titles.set(key, title);
    }
  }
  return { names, titles };
}

/** Drop leading amount words, numbers and units: "1 portion of" and "2 tbsp of". */
function stripAmount(words: string[], units: boolean): string[] {
  let i = 0;
  while (i < words.length) {
    const word = words[i] as string;
    if (AMOUNT_WORDS.has(word) || NUMERIC.test(word) || (units && normalizeUnit(word) !== null))
      i += 1;
    else break;
  }
  // Keep a lone word: "a" or "all" on its own is not an amount.
  return i === words.length ? words : words.slice(i);
}

/** An amount, a unit, "the" and the like: nothing that names a part. */
const isFiller = (word: string): boolean =>
  AMOUNT_WORDS.has(word) || LEADERS.has(word) || NUMERIC.test(word) || normalizeUnit(word) !== null;

/**
 * The part of the recipe that an ingredient line refers to, as the recipe
 * names it, or null when the line is a plain ingredient. `section` is the
 * heading the line sits under: "the above" means the heading before it. Leave
 * it out when unknown, and "the above" means the last heading.
 */
export function findComponent(
  originalText: string,
  parts: ComponentParts,
  section?: string | null,
): string | null {
  if (parts.names.size === 0 && parts.titles.size === 0) return null;
  let text = originalText.toLowerCase().replace(/\s+/g, ' ').trim();
  const marked = TRAILING_MARKER.test(text);
  const above = marked && ABOVE.test(text);
  text = text.replace(TRAILING_MARKER, '');
  text = dropParentheses(text).split(',')[0] as string;
  const all = text.split(/\s+/).filter(Boolean);
  const suffix = TRAILING_PARTS.exec(text)?.[1] ?? null;
  const stripped =
    suffix === null ? null : text.replace(TRAILING_PARTS, '').split(/\s+/).filter(Boolean);
  if (above && parts.names.size > 0 && all.every(isFiller)) {
    return nearestBefore(parts, section);
  }

  const lookup = (words: string[], bare: boolean, trailing: boolean): string | null => {
    let led = false;
    while (words.length > 1 && LEADERS.has(words[0] as string)) {
      words.shift();
      led = true;
    }
    const key = normalizePart(words.join(' '));
    if (!key) return null;
    const named = parts.names.get(key);
    if (named !== undefined && (led || marked || trailing)) return named;
    // A component recipe may be named bare ("1 portion chimichurri"). Only
    // counts, portion words and "of" may stand before it, never a unit:
    // "1 jar pasta sauce" is shop-bought sauce, not the recipe "pasta sauce".
    const title = parts.titles.get(key);
    if (title !== undefined && (led || marked || bare)) return title;
    return null;
  };
  const read = (words: string[], trailing: boolean): string | null =>
    lookup(stripAmount([...words], true), false, trailing) ??
    lookup(stripAmount([...words], false), true, trailing);
  // The words as written first. Then without a trailing "mixture" or "ingredients".
  // "mixture" may also stand for a heading that says "mix": "the spice mixture" is "Spice mix".
  if (stripped === null) return read(all, false);
  return (
    read(all, false) ??
    read(stripped, true) ??
    (suffix === 'mixture' ? read([...stripped, 'mix'], true) : null)
  );
}

/** The heading before `section` in the recipe's order; the last heading when it is unknown. */
function nearestBefore(parts: ComponentParts, section: string | null | undefined): string | null {
  const names = [...parts.names];
  if (section === undefined) return names.pop()?.[1] ?? null;
  if (section === null) return null;
  const at = names.findIndex(([key]) => key === normalizePart(section));
  return at > 0 ? (names[at - 1] as [string, string])[1] : null;
}
