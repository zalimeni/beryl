// GENERATED from packages/core/src/connector/recipe-input.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// The checks on the input of the connector's recipe tools. Pure.
//
// The rules are the recipe editor's (apps/web/lib/recipes/validate.ts): the
// same limits, tag rules, and course rule. A parity test compares the two.

import { normalizeTag, TAG_LIMITS } from './tags.ts';
import { applyCourseRule, isRecipeCourse, RECIPE_COURSES, sortCourses } from './courses.ts';
import type { RecipeCourse } from './courses.ts';
import { RECIPE_LIMITS } from './recipe-limits.ts';
import { parseInstagramPostUrl } from './instagram-export.ts';
import { splitSteps } from './split-steps.ts';
import { EDIT_LIMITS } from './fix.ts';

/** A recipe tool's input is wrong. The message is shown to the assistant. */
export class RecipeInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RecipeInputError';
  }
}

type Args = Record<string, unknown>;

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
// The same, without tab and newline, which notes may hold.
// eslint-disable-next-line no-control-regex
const CONTROL_IN_TEXT = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/;

function checkKeys(args: Args, allowed: readonly string[]): void {
  for (const key of Object.keys(args)) {
    if (!allowed.includes(key)) {
      throw new RecipeInputError(`unknown argument: ${key.slice(0, 40)}`);
    }
  }
}

// Characters that change the direction of text or take no width, so what a
// person sees differs from what is stored.
const HIDDEN =
  /[\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u{E0000}-\u{E007F}]/gu;
// The sequences that need such a character: a zero-width joiner between two
// emoji, and the tag characters of a subdivision flag. These are kept.
const EMOJI =
  /((?<=\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]*)\u200D(?=\p{Extended_Pictographic})|\u{1F3F4}[\u{E0020}-\u{E007E}]+\u{E007F})/u;

/** The text without hidden characters. */
export function stripHidden(text: string): string {
  // Splitting on a capture group puts the kept sequences at the odd places.
  return text
    .split(new RegExp(EMOJI, 'gu'))
    .map((part, i) => (i % 2 === 1 ? part : part.replace(HIDDEN, '')))
    .join('');
}

/** One line of text, trimmed, or null when not given or blank. */
function oneLine(value: unknown, what: string, max: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new RecipeInputError(`${what} must be text`);
  const text = stripHidden(value).trim();
  if (text.length > max) {
    throw new RecipeInputError(`${what} must be ${max} characters or fewer`);
  }
  if (CONTROL.test(text)) throw new RecipeInputError(`${what} must be one line of plain text`);
  return text === '' ? null : text;
}

function titleOf(value: unknown): string {
  const title = oneLine(value, 'title', RECIPE_LIMITS.title);
  if (title === null) throw new RecipeInputError('title is required');
  return title;
}

/** Notes, trimmed, or null when not given or blank. */
function notesOf(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new RecipeInputError('notes must be text');
  const notes = stripHidden(value).replace(/\r\n?/g, '\n').trim();
  if (notes.length > RECIPE_LIMITS.notes) {
    throw new RecipeInputError(`notes must be ${RECIPE_LIMITS.notes} characters or fewer`);
  }
  if (CONTROL_IN_TEXT.test(notes)) throw new RecipeInputError('notes must be plain text');
  return notes === '' ? null : notes;
}

function wholeNumber(value: unknown, what: string, min: number, max: number): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new RecipeInputError(`${what} must be a whole number from ${min} to ${max}`);
  }
  return value;
}

function textList(value: unknown, what: string): string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
    throw new RecipeInputError(`${what} must be a list of text`);
  }
  return value;
}

/** Cleaned tags, without repeats. A tag holds no comma, as in the editor. */
function tagsOf(value: unknown): string[] {
  const tags: string[] = [];
  for (const item of textList(value, 'tags')) {
    const raw = stripHidden(item);
    if (raw.trim() === '') continue;
    const tag = normalizeTag(raw);
    if (tag === null) {
      throw new RecipeInputError(
        `each tag must be ${TAG_LIMITS.length} characters or fewer, with no comma`,
      );
    }
    if (!tags.includes(tag)) tags.push(tag);
  }
  if (tags.join(', ').length > RECIPE_LIMITS.tagsText) {
    throw new RecipeInputError('too many tags');
  }
  return tags;
}

function coursesOf(value: unknown): RecipeCourse[] {
  const courses: RecipeCourse[] = [];
  for (const raw of textList(value, 'courses')) {
    const name = raw.trim().toLowerCase();
    if (name === '') continue;
    if (!isRecipeCourse(name)) {
      throw new RecipeInputError(`courses must be from: ${RECIPE_COURSES.join(', ')}`);
    }
    if (!courses.includes(name)) courses.push(name);
  }
  // The editor's standard order.
  return sortCourses(courses);
}

/** The course rule, then the tag limit, in the editor's order. */
export function courseRule(
  tags: readonly string[],
  courses: readonly RecipeCourse[],
): { tags: string[]; courses: RecipeCourse[] } {
  const split = applyCourseRule(tags, courses);
  if (split.tags.length > TAG_LIMITS.tags) {
    throw new RecipeInputError(`use at most ${TAG_LIMITS.tags} tags`);
  }
  return split;
}

/** A recipe to create, checked. */
export interface NewRecipe {
  title: string;
  /** The ingredients as the editor's box holds them: one line each. */
  ingredientsText: string;
  steps: string[];
  servings: number | null;
  activeMinutes: number | null;
  unattendedMinutes: number | null;
  sourceName: string | null;
  sourceUrl: string | null;
  notes: string | null;
  tags: string[];
  courses: RecipeCourse[];
}

function ingredientsTextOf(value: unknown): string {
  const lines: string[] = [];
  for (const raw of textList(value, 'ingredients')) {
    const line = stripHidden(raw).trim();
    if (line === '') continue;
    if ([...line].length > EDIT_LIMITS.partChars) {
      throw new RecipeInputError(
        `each ingredient line must be ${EDIT_LIMITS.partChars} characters or fewer`,
      );
    }
    if (CONTROL.test(line.replace(/\t/g, ' '))) {
      throw new RecipeInputError('each ingredient must be one line of plain text');
    }
    lines.push(line);
  }
  if (lines.length > RECIPE_LIMITS.ingredientLines) {
    throw new RecipeInputError(`use at most ${RECIPE_LIMITS.ingredientLines} ingredient lines`);
  }
  const text = lines.join('\n');
  if (text.length > RECIPE_LIMITS.ingredientsText) {
    throw new RecipeInputError(
      `the ingredients must be ${RECIPE_LIMITS.ingredientsText} characters or fewer`,
    );
  }
  return text;
}

/** One step per item: a line break inside a step becomes a space. */
function stepsOf(value: unknown): string[] {
  const text = textList(value, 'steps')
    .map((step) => stripHidden(step).replace(/\s+/g, ' ').trim())
    .filter((step) => step !== '')
    .join('\n');
  if (text.length > RECIPE_LIMITS.stepsText) {
    throw new RecipeInputError(`the steps must be ${RECIPE_LIMITS.stepsText} characters or fewer`);
  }
  if (CONTROL_IN_TEXT.test(text)) throw new RecipeInputError('each step must be plain text');
  return splitSteps(text);
}

/** The post an address points to, whatever its query. */
function instagramPost(address: string) {
  const bare = new URL(address);
  bare.search = '';
  bare.hash = '';
  return parseInstagramPostUrl(bare.href);
}

/**
 * The address to store: trimmed, http or https. An Instagram post is kept in
 * its one form, without the query ("?igsh=..."), so a later share or import
 * finds it.
 */
function sourceUrlOf(value: unknown): string | null {
  const address = oneLine(value, 'source_url', RECIPE_LIMITS.sourceUrl);
  if (address === null) return null;
  let protocol = '';
  try {
    protocol = new URL(address).protocol;
  } catch {
    // Not an address: refused below.
  }
  if (protocol !== 'http:' && protocol !== 'https:') {
    throw new RecipeInputError('source_url must be a full http:// or https:// address');
  }
  return instagramPost(address)?.url ?? address;
}

export const CREATE_FIELDS = [
  'title',
  'ingredients',
  'steps',
  'servings',
  'active_minutes',
  'unattended_minutes',
  'source_name',
  'source_url',
  'notes',
  'tags',
  'courses',
] as const;

/** Check the arguments of `create_recipe`: one recipe. */
export function parseNewRecipe(args: Args): NewRecipe {
  checkKeys(args, CREATE_FIELDS);
  const title = titleOf(args['title']);
  const ingredientsText = ingredientsTextOf(args['ingredients']);
  const steps = stepsOf(args['steps']);
  // Beryl hides a recipe that has neither.
  if (ingredientsText === '' && steps.length === 0) {
    throw new RecipeInputError('give the ingredients or the steps');
  }
  const { tags, courses } = courseRule(
    tagsOf(args['tags'] ?? []),
    coursesOf(args['courses'] ?? []),
  );
  return {
    title,
    ingredientsText,
    steps,
    servings: wholeNumber(args['servings'], 'servings', 1, RECIPE_LIMITS.servings),
    activeMinutes: wholeNumber(args['active_minutes'], 'active_minutes', 0, RECIPE_LIMITS.minutes),
    unattendedMinutes: wholeNumber(
      args['unattended_minutes'],
      'unattended_minutes',
      0,
      RECIPE_LIMITS.minutes,
    ),
    sourceName: oneLine(args['source_name'], 'source_name', RECIPE_LIMITS.sourceName),
    sourceUrl: sourceUrlOf(args['source_url']),
    notes: notesOf(args['notes']),
    tags,
    courses,
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The statuses the connector may set. */
export const SETTABLE_STATUSES = ['to_try', 'keep'] as const;

/** The most recipes one `retitle_recipes` call may change. */
export const RETITLE_MAX = 50;

export const UPDATE_FIELDS = [
  'title',
  'notes',
  'tags',
  'courses',
  'status',
  'servings',
  'active_minutes',
  'unattended_minutes',
] as const;

/** One change for `connector_update_recipes`: a key that is present is written. */
export interface RecipeChange {
  id: string;
  title?: string;
  notes?: string | null;
  tags?: string[];
  courses?: RecipeCourse[];
  status?: (typeof SETTABLE_STATUSES)[number];
  servings?: number | null;
  active_minutes?: number | null;
  unattended_minutes?: number | null;
  /** Drop this one tag, if the recipe has it. */
  remove_tag?: string;
}

function recipeIdOf(value: unknown): string {
  if (typeof value !== 'string' || !UUID.test(value)) {
    throw new RecipeInputError('id must be a recipe id');
  }
  return value.toLowerCase();
}

/**
 * Check the arguments of `update_recipe`: one recipe and at least one field.
 * A null clears notes, servings, or a time. The course rule is not applied
 * yet: it needs the recipe's stored tags and courses.
 */
export function parseRecipeUpdate(args: Args): RecipeChange {
  checkKeys(args, ['id', ...UPDATE_FIELDS]);
  const change: RecipeChange = { id: recipeIdOf(args['id']) };
  const given = (key: string) => args[key] !== undefined;
  if (given('title')) change.title = titleOf(args['title']);
  if (given('notes')) change.notes = notesOf(args['notes']);
  if (given('tags')) change.tags = tagsOf(args['tags']);
  if (given('courses')) change.courses = coursesOf(args['courses']);
  if (given('status')) {
    const status = SETTABLE_STATUSES.find((value) => value === args['status']);
    if (status === undefined) {
      throw new RecipeInputError(`status must be one of: ${SETTABLE_STATUSES.join(', ')}`);
    }
    change.status = status;
  }
  if (given('servings')) {
    change.servings = wholeNumber(args['servings'], 'servings', 1, RECIPE_LIMITS.servings);
  }
  for (const key of ['active_minutes', 'unattended_minutes'] as const) {
    if (given(key)) change[key] = wholeNumber(args[key], key, 0, RECIPE_LIMITS.minutes);
  }
  if (Object.keys(change).length === 1) {
    throw new RecipeInputError('give at least one field to change');
  }
  return change;
}

/**
 * Check the arguments of `retitle_recipes`: up to fifty titles, each recipe
 * once, and optionally one tag to drop from all of them.
 */
export function parseRetitles(args: Args): RecipeChange[] {
  checkKeys(args, ['titles', 'remove_tag']);
  const rawTag = args['remove_tag'];
  let removeTag: string | null = null;
  if (rawTag !== undefined && rawTag !== null && rawTag !== '') {
    removeTag = typeof rawTag === 'string' ? normalizeTag(rawTag) : null;
    if (removeTag === null) throw new RecipeInputError('remove_tag is not a valid tag');
  }
  const list = args['titles'];
  if (!Array.isArray(list) || list.length === 0 || list.length > RETITLE_MAX) {
    throw new RecipeInputError(`titles must be a list of 1 to ${RETITLE_MAX}`);
  }
  const changes = list.map((raw: unknown): RecipeChange => {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw new RecipeInputError('each title must be an object with id and title');
    }
    const one = raw as Args;
    checkKeys(one, ['id', 'title']);
    return {
      id: recipeIdOf(one['id']),
      title: titleOf(one['title']),
      ...(removeTag === null ? {} : { remove_tag: removeTag }),
    };
  });
  if (new Set(changes.map((change) => change.id)).size !== changes.length) {
    throw new RecipeInputError('each recipe may appear once');
  }
  return changes;
}
