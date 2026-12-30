// GENERATED from packages/core/src/connector/shape.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// Turn database rows into compact, size-capped tool output. Pure.
//
// Ids, enums, numbers, and dates go at the top level of each item. Every
// free-text field from stored data goes inside `untrusted`, cleaned and
// capped (see untrusted.ts). Rows arrive as `unknown`, so each field is
// read with a type check, and a missing or odd field becomes null.

import { isRecipeCourse } from './courses.ts';
import { capList, cleanUntrusted } from './untrusted.ts';

/** Size limits on tool input and output. docs/connector.md lists them. */
export const CONNECTOR_LIMITS = {
  /** Recipes per search page, by default and at most. */
  searchDefault: 10,
  searchMax: 25,
  /** Search text, in characters. */
  queryChars: 100,
  /** How far a search cursor may page, in recipes. */
  maxOffset: 500,
  /** A title in search results. */
  titleChars: 120,
  /** Tags per recipe in search results. */
  searchTags: 10,
  /** Ingredient names in a search row's summary, and its length. */
  summaryNames: 8,
  summaryChars: 200,
  /** Ingredient lines read per recipe for a search summary. */
  summaryLines: 40,
  /** One recipe in get_recipe. */
  detailTitleChars: 200,
  sourceChars: 200,
  urlChars: 300,
  // The editor's limit, so update_recipe can rewrite notes without losing any.
  notesChars: 10_000,
  lines: 80,
  lineChars: 200,
  steps: 40,
  stepChars: 1200,
  /** The whole get_recipe result, in characters of JSON. Steps are dropped from the end to fit. */
  recipeChars: 40_000,
  /** Planned or cooked meals in one week. */
  weekMeals: 60,
  /** A title in the week plan. */
  weekTitleChars: 120,
} as const;

type Row = Record<string, unknown>;

function asRow(value: unknown): Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Row) : {};
}
function text(row: Row, key: string): string | null {
  const value = row[key];
  return typeof value === 'string' ? value : null;
}
function int(row: Row, key: string): number | null {
  const value = row[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
function texts(row: Row, key: string): string[] {
  const value = row[key];
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

/** Total time: active plus unattended minutes, or null when neither is known. */
export function totalMinutes(active: number | null, unattended: number | null): number | null {
  if (active === null && unattended === null) return null;
  return (active ?? 0) + (unattended ?? 0);
}

/** Cleaned tags, capped, with empty ones left out. */
function cleanTags(tags: readonly string[], max: number): string[] {
  return capList(
    tags.map((tag) => cleanUntrusted(tag, 40)).filter((tag): tag is string => tag !== null),
    max,
  ).items;
}

/**
 * A recipe's courses. They come from a database enum, so they are not
 * untrusted free text and sit outside `untrusted`. Still, only short
 * lowercase words are kept, so a value outside the enum cannot pass, and
 * repeats are merged. At most 8, the number of courses.
 */
function cleanCourses(value: readonly string[]): string[] {
  const courses: string[] = [];
  for (const course of value) {
    if (isRecipeCourse(course) && !courses.includes(course) && courses.length < 8) {
      courses.push(course);
    }
  }
  return courses;
}

/**
 * A short ingredient summary per recipe: the catalog name, or else the
 * parsed item, of its lines in order, without repeats, at most
 * `summaryNames`, joined with commas.
 */
export function ingredientSummaries(lines: readonly unknown[]): Map<string, string> {
  const names = new Map<string, string[]>();
  for (const raw of lines) {
    const line = asRow(raw);
    const recipeId = text(line, 'recipe_id');
    // A text line is not an ingredient, so it takes no summary slot.
    if (recipeId === null || text(line, 'kind') === 'text') continue;
    const name = text(asRow(line['canonical_ingredients']), 'name') ?? text(line, 'item') ?? null;
    const cleaned = cleanUntrusted(name, 40)?.toLowerCase();
    if (cleaned === undefined) continue;
    const list = names.get(recipeId) ?? [];
    if (list.length < CONNECTOR_LIMITS.summaryNames && !list.includes(cleaned)) list.push(cleaned);
    names.set(recipeId, list);
  }
  const summaries = new Map<string, string>();
  for (const [id, list] of names) {
    const summary = cleanUntrusted(list.join(', '), CONNECTOR_LIMITS.summaryChars);
    if (summary !== null) summaries.set(id, summary);
  }
  return summaries;
}

/** Last cooked date and count per recipe, from `recipe_cook_stats`. */
export function cookStats(
  rows: readonly unknown[],
): Map<string, { last: string | null; count: number }> {
  const stats = new Map<string, { last: string | null; count: number }>();
  for (const raw of rows) {
    const row = asRow(raw);
    const id = text(row, 'recipe_id');
    if (id !== null)
      stats.set(id, { last: text(row, 'last_cooked_on'), count: int(row, 'cook_count') ?? 0 });
  }
  return stats;
}

export interface SearchRow {
  id: string;
  status: string | null;
  role: string | null;
  /** What the recipe is for: main, side, dessert, breakfast, baking, snack, drink, component. May be empty. */
  courses: string[];
  active_minutes: number | null;
  total_minutes: number | null;
  last_cooked_on: string | null;
  times_cooked: number;
  untrusted: { title: string | null; tags: string[]; ingredients: string | null };
}

/** One compact row per recipe from `recipe_list`, with summaries and cook stats joined in. */
export function shapeSearchRows(
  recipes: readonly unknown[],
  lines: readonly unknown[],
  stats: readonly unknown[],
): SearchRow[] {
  const summaries = ingredientSummaries(lines);
  const cooked = cookStats(stats);
  const rows: SearchRow[] = [];
  for (const raw of recipes) {
    const recipe = asRow(raw);
    const id = text(recipe, 'id');
    if (id === null) continue;
    const active = int(recipe, 'active_minutes');
    rows.push({
      id,
      status: text(recipe, 'status'),
      role: text(recipe, 'role'),
      courses: cleanCourses(texts(recipe, 'courses')),
      active_minutes: active,
      total_minutes: totalMinutes(active, int(recipe, 'unattended_minutes')),
      last_cooked_on: cooked.get(id)?.last ?? null,
      times_cooked: cooked.get(id)?.count ?? 0,
      untrusted: {
        title: cleanUntrusted(text(recipe, 'title'), CONNECTOR_LIMITS.titleChars),
        tags: cleanTags(texts(recipe, 'tags'), CONNECTOR_LIMITS.searchTags),
        ingredients: summaries.get(id) ?? null,
      },
    });
  }
  return rows;
}

export interface RecipeDetail {
  id: string;
  status: string | null;
  role: string | null;
  /** What the recipe is for: main, side, dessert, breakfast, baking, snack, drink, component. May be empty. */
  courses: string[];
  servings: number | null;
  active_minutes: number | null;
  total_minutes: number | null;
  last_cooked_on: string | null;
  times_cooked: number;
  ingredients_omitted: number;
  steps_omitted: number;
  /**
   * The lines of `untrusted.ingredients` that are not ingredients (kind text),
   * by their place in that list, from 0. Built here, never from stored text.
   */
  text_lines: { index: number; text: true }[];
  untrusted: {
    title: string | null;
    tags: string[];
    source_name: string | null;
    source_url: string | null;
    notes: string | null;
    ingredients: { section: string | null; text: string }[];
    steps: string[];
  };
}

/** Only an http or https address, capped. Anything else is left out. */
function webAddress(value: string | null): string | null {
  const cleaned = cleanUntrusted(value, CONNECTOR_LIMITS.urlChars);
  if (cleaned === null || !/^https?:\/\/[^\s]+$/i.test(cleaned)) return null;
  return cleaned;
}

/** One recipe with its lines and steps, every list and text capped, the whole within `recipeChars`. */
export function shapeRecipe(
  recipeRaw: unknown,
  linesRaw: readonly unknown[],
  statsRaw: readonly unknown[],
): RecipeDetail | null {
  const recipe = asRow(recipeRaw);
  const id = text(recipe, 'id');
  if (id === null) return null;
  const L = CONNECTOR_LIMITS;

  const allLines = linesRaw
    .map(asRow)
    .map((line) => ({
      section: cleanUntrusted(text(line, 'section'), 80),
      text: cleanUntrusted(text(line, 'original_text'), L.lineChars),
      isText: text(line, 'kind') === 'text',
    }))
    .filter(
      (line): line is { section: string | null; text: string; isText: boolean } =>
        line.text !== null,
    );
  const lines = capList(allLines, L.lines);
  const allSteps = texts(recipe, 'steps')
    .map((step) => cleanUntrusted(step, L.stepChars))
    .filter((step): step is string => step !== null);
  const steps = capList(allSteps, L.steps);
  const cooked = cookStats(statsRaw).get(id);
  const active = int(recipe, 'active_minutes');

  const detail: RecipeDetail = {
    id,
    status: text(recipe, 'status'),
    role: text(recipe, 'role'),
    courses: cleanCourses(texts(recipe, 'courses')),
    servings: int(recipe, 'servings'),
    active_minutes: active,
    total_minutes: totalMinutes(active, int(recipe, 'unattended_minutes')),
    last_cooked_on: cooked?.last ?? null,
    times_cooked: cooked?.count ?? 0,
    ingredients_omitted: lines.omitted,
    steps_omitted: steps.omitted,
    text_lines: lines.items.flatMap((line, index) =>
      line.isText ? [{ index, text: true as const }] : [],
    ),
    untrusted: {
      title: cleanUntrusted(text(recipe, 'title'), L.detailTitleChars),
      tags: cleanTags(texts(recipe, 'tags'), 20),
      source_name: cleanUntrusted(text(recipe, 'source_name'), L.sourceChars),
      source_url: webAddress(text(recipe, 'source_url')),
      notes: cleanUntrusted(text(recipe, 'notes'), L.notesChars),
      ingredients: lines.items.map(({ section, text }) => ({ section, text })),
      steps: steps.items,
    },
  };
  // Steps are dropped to fit. The other fields are capped one by one, and at
  // their largest together they can still pass the budget, which is well
  // inside what Claude accepts.
  while (JSON.stringify(detail).length > L.recipeChars && detail.untrusted.steps.length > 0) {
    detail.untrusted.steps.pop();
    detail.steps_omitted += 1;
  }
  return detail;
}

export interface WeekMeal {
  recipe_id: string | null;
  slot: string | null;
  /** The date the meal was cooked, or null when it is not logged as cooked. */
  cooked_on: string | null;
  untrusted: { title: string | null };
}

export interface WeekDay {
  date: string;
  planned: WeekMeal[];
  /** Meals logged as cooked on this day that were not on the plan. */
  cooked_unplanned: WeekMeal[];
}

/**
 * The plan for `days`: planned meals (`plan_entries` with `recipes(title)`
 * and `cooked_meals(cooked_on)`) and unplanned cooked meals (`cooked_meals`
 * with no plan entry, with `recipes(title)`), by day, at most `weekMeals`
 * of each. Rows on days outside `days` are dropped.
 */
export function shapeWeek(
  days: readonly string[],
  entriesRaw: readonly unknown[],
  cookedRaw: readonly unknown[],
): { days: WeekDay[]; omitted: number } {
  const byDay = new Map(
    days.map((date) => [date, { date, planned: [], cooked_unplanned: [] } as WeekDay]),
  );
  let omitted = 0;
  const title = (row: Row) =>
    cleanUntrusted(text(asRow(row['recipes']), 'title'), CONNECTOR_LIMITS.weekTitleChars);

  const entries = capList(entriesRaw.map(asRow), CONNECTOR_LIMITS.weekMeals);
  omitted += entries.omitted;
  for (const entry of entries.items) {
    const day = byDay.get(text(entry, 'planned_on') ?? '');
    if (day === undefined) continue;
    day.planned.push({
      recipe_id: text(entry, 'recipe_id'),
      slot: text(entry, 'slot'),
      cooked_on: text(asRow(entry['cooked_meals']), 'cooked_on'),
      untrusted: { title: title(entry) },
    });
  }

  const cooked = capList(cookedRaw.map(asRow), CONNECTOR_LIMITS.weekMeals);
  omitted += cooked.omitted;
  for (const meal of cooked.items) {
    const cookedOn = text(meal, 'cooked_on');
    const day = byDay.get(cookedOn ?? '');
    if (day === undefined) continue;
    day.cooked_unplanned.push({
      recipe_id: text(meal, 'recipe_id'),
      slot: null,
      cooked_on: cookedOn,
      untrusted: { title: title(meal) },
    });
  }
  return { days: [...byDay.values()], omitted };
}
