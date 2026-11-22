// Turn one Paprika recipe into a draft for Beryl. Pure.
//
// The recipe comes from a file, so it is untrusted. Every field is read only
// if the object has it itself. Only text and numbers are read. Text becomes
// plain text: tags are removed, character references are decoded once,
// hidden and direction-changing characters are removed, and every field has a
// limit. A limit that cuts or drops something adds a warning.

import { MAX_MINUTES } from '../recipe-import/duration';
import { htmlToLines, htmlToText } from '../recipe-import/html-text';
import { LIMITS, limitList, truncateText, type LimitedList } from '../recipe-import/limits';
import { parseServings } from '../recipe-import/servings';
import { applyCourseRule, type RecipeCourse } from '../recipes/courses';
import { splitSteps } from '../recipe-import/split-steps';
import { parseLooseDuration } from './duration';
import { pickPaprikaFields, type PaprikaValue } from './fields';
import { PAPRIKA_LIMITS } from './limits';
import { cleanTags, TAG_LIMITS } from './tags';

/** A recipe ready for the Beryl editor's fields. */
export interface PaprikaDraft {
  title: string;
  /** One ingredient line per entry. Section header lines such as "For the sauce:" stay as lines. */
  ingredients: string[];
  /** One step per entry, in order, with any leading step number removed. */
  steps: string[];
  notes: string | null;
  servings: number | null;
  /**
   * Prep plus cook time, or the total time when that is all there is.
   * Paprika does not say which part is hands-on, so this errs on the strict
   * side. Unattended time is never filled in.
   */
  activeMinutes: number | null;
  sourceName: string | null;
  /** An http or https address, or null. */
  sourceUrl: string | null;
  /** 1 to 5, or null. Paprika's 0 means "not rated". */
  rating: number | null;
  /**
   * Paprika's categories as tags: cleaned, with no repeats, at most 20.
   * A category that is a course name or synonym is a course instead.
   */
  tags: string[];
  /** Courses from the categories that match a course name or synonym, in standard order. */
  courses: RecipeCourse[];
}

export interface PaprikaMapResult {
  /** Null when the recipe cannot be used: it is not an object, or it has no title. */
  draft: PaprikaDraft | null;
  /** Short plain sentences about what was missing, cut, or could not be read. */
  warnings: string[];
}

/** Text from a field, as one line of plain text. Anything but text is "". */
function textField(value: PaprikaValue): string {
  return typeof value === 'string' ? htmlToText(value) : '';
}

/** Lines of plain text from a field. Anything but text gives no lines. */
function linesField(value: PaprikaValue): string[] {
  return typeof value === 'string' ? htmlToLines(value) : [];
}

/**
 * Keep whole lines while their text fits in `maxChars`, counting one
 * character for each line break. Later lines are dropped.
 */
function fitChars(list: LimitedList, maxChars: number): { list: LimitedList; cut: boolean } {
  const items: string[] = [];
  let used = 0;
  for (const item of list.items) {
    const next = used + item.length + (items.length > 0 ? 1 : 0);
    if (next > maxChars) return { list: { ...list, items, dropped: true }, cut: true };
    items.push(item);
    used = next;
  }
  return { list, cut: false };
}

function readRating(value: PaprikaValue, warnings: string[]): number | null {
  if (value === null || value === '') return null;
  const number =
    typeof value === 'number' ? value : /^\s*\d{1,2}\s*$/.test(value) ? Number(value) : NaN;
  if (number === 0) return null; // Paprika's 0 means "not rated".
  if (Number.isInteger(number) && number >= 1 && number <= 5) return number;
  warnings.push('The rating could not be read.');
  return null;
}

/** An http or https address with no fragment and no user name or password, or null. */
function webAddress(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  url.username = '';
  url.password = '';
  url.hash = '';
  return url.href;
}

function readActiveMinutes(
  prep: PaprikaValue,
  cook: PaprikaValue,
  total: PaprikaValue,
  warnings: string[],
): number | null {
  const given = [prep, cook, total].filter((value) => value !== null && value !== '');
  const read = (value: PaprikaValue): number => parseLooseDuration(value) ?? 0;
  const readable = given.filter((value) => parseLooseDuration(value) !== null).length;
  if (given.length > readable) warnings.push('A time in the recipe could not be read.');

  const sum = read(prep) + read(cook);
  if (sum > MAX_MINUTES) {
    warnings.push('The times in the recipe are too long.');
    return null;
  }
  if (sum > 0) return sum;
  if (read(total) > 0) {
    warnings.push('Only a total time was found. It is used as active time.');
    return read(total);
  }
  // A time of zero counts as missing, as in the web page import.
  if (given.length === 0) warnings.push('No time was found.');
  else warnings.push('No time could be read.');
  return null;
}

/**
 * Paprika's categories as courses and tags. Each is read as plain text, then
 * cleaned with the tag rules. A category that matches a course name or
 * synonym becomes a course and not a tag ("Dinner" gives `main`). A category
 * that breaks a rule is left out with a warning, and so are those past the
 * limit. It never fails the recipe.
 */
function readTags(
  categories: readonly string[] | null,
  warnings: string[],
): { tags: string[]; courses: RecipeCourse[] } {
  if (categories === null) return { tags: [], courses: [] };
  // Courses come off the raw categories first, so a course-like category
  // past the tag limit still becomes a course instead of being cut.
  const split = applyCourseRule(categories.map((category) => htmlToText(category)));
  const { tags, dropped } = cleanTags(split.tags);
  if (dropped === 1) {
    warnings.push(
      `1 category was left out. A tag has at most ${TAG_LIMITS.length} characters and no comma, and a recipe has at most ${TAG_LIMITS.tags} tags.`,
    );
  } else if (dropped > 1) {
    warnings.push(
      `${dropped} categories were left out. A tag has at most ${TAG_LIMITS.length} characters and no comma, and a recipe has at most ${TAG_LIMITS.tags} tags.`,
    );
  }
  return { tags, courses: split.courses };
}

/**
 * Map a Paprika recipe (the parsed JSON of one `.paprikarecipe`) to a draft.
 *
 * - `name` is the title. It is cut at 200 characters.
 * - `ingredients` is split on line breaks into ingredient lines. Section
 *   header lines stay as lines, as the editor keeps them.
 * - `directions` is split into steps the way the editor splits pasted steps.
 * - `notes` and then `description` (when it is not empty) are the notes.
 * - `servings` is read with the web page import's servings reader.
 * - Times: `prep_time` plus `cook_time` is the active time. When only
 *   `total_time` is given, that is used. Unattended time is left empty.
 * - `rating` is 1 to 5. Paprika's 0 means "not rated", so it is null.
 * - `source` is the source name. `source_url` is the source address when it
 *   is an http or https address.
 * - `categories` become tags, cleaned with the tag rules, except that one
 *   matching a course name or synonym (case ignored) becomes a course and
 *   not a tag. One that cannot be a tag is left out with a warning.
 *
 * Any other field is ignored, so a photo is never read. Never throws.
 */
export function paprikaToRecipeDraft(value: unknown): PaprikaMapResult {
  const fields = pickPaprikaFields(value);
  if (fields === null) return { draft: null, warnings: ['The recipe is not readable.'] };

  const warnings: string[] = [];

  const fullTitle = textField(fields.name);
  if (fullTitle === '') return { draft: null, warnings: ['The recipe has no title.'] };
  const title = truncateText(fullTitle, LIMITS.title);
  if (title.cut) warnings.push(`The title was shortened to ${LIMITS.title} characters.`);

  // Ingredients: one line each.
  const ingredientList = limitList(
    linesField(fields.ingredients),
    LIMITS.ingredientLines,
    LIMITS.ingredientLine,
  );
  const ingredientFit = fitChars(ingredientList, PAPRIKA_LIMITS.ingredientsChars);
  if (ingredientFit.list.items.length === 0) warnings.push('No ingredients found.');
  if (ingredientFit.list.shortened) {
    warnings.push(`Some ingredient lines were shortened to ${LIMITS.ingredientLine} characters.`);
  }
  if (ingredientFit.list.dropped) {
    warnings.push('Some ingredient lines were left out because there were too many.');
  }

  // Steps: the editor's rule, applied to each cleaned line.
  const stepList = limitList(
    splitSteps(linesField(fields.directions).join('\n')),
    LIMITS.steps,
    LIMITS.step,
  );
  const stepFit = fitChars(stepList, PAPRIKA_LIMITS.stepsChars);
  if (stepFit.list.items.length === 0) warnings.push('No steps found.');
  if (stepFit.list.shortened)
    warnings.push(`Some steps were shortened to ${LIMITS.step} characters.`);
  if (stepFit.list.dropped) warnings.push('Some steps were left out because there were too many.');

  // Notes: the description first, as a short introduction, then the notes.
  const noteParts = [linesField(fields.description), linesField(fields.notes)]
    .map((lines) => lines.join('\n'))
    .filter((part) => part !== '');
  const notes = truncateText(noteParts.join('\n\n'), PAPRIKA_LIMITS.notes);
  if (notes.cut) warnings.push('The notes were shortened.');

  const servings = parseServings(fields.servings);
  if (servings === null) {
    warnings.push(
      fields.servings === null || fields.servings === ''
        ? 'No servings found.'
        : 'The servings could not be read.',
    );
  }

  const activeMinutes = readActiveMinutes(
    fields.prep_time,
    fields.cook_time,
    fields.total_time,
    warnings,
  );

  const sourceNameFull = textField(fields.source);
  const sourceName = sourceNameFull === '' ? null : truncateText(sourceNameFull, LIMITS.sourceName);
  if (sourceName?.cut)
    warnings.push(`The source name was shortened to ${LIMITS.sourceName} characters.`);

  let sourceUrl: string | null = null;
  const rawUrl = typeof fields.source_url === 'string' ? htmlToText(fields.source_url) : '';
  if (rawUrl !== '') {
    sourceUrl = webAddress(rawUrl);
    if (sourceUrl === null) {
      warnings.push('The source address is not a web address. It was left out.');
    } else if (sourceUrl.length > LIMITS.sourceUrl) {
      sourceUrl = null;
      warnings.push('The source address was too long. It was left out.');
    }
  }

  const { tags, courses } = readTags(fields.categories, warnings);
  return {
    draft: {
      title: title.text,
      ingredients: ingredientFit.list.items,
      steps: stepFit.list.items,
      notes: notes.text === '' ? null : notes.text,
      servings,
      activeMinutes,
      sourceName: sourceName?.text ?? null,
      sourceUrl,
      rating: readRating(fields.rating, warnings),
      tags,
      courses,
    },
    warnings,
  };
}
