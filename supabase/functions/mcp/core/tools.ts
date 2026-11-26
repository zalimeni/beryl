// GENERATED from packages/core/src/connector/tools.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// The connector's tools: their definitions for `tools/list`, their
// argument checks, and their queries. Read only. The database is passed in
// as a Db that runs as the caller, so row-level security decides what each
// tool sees. Every result carries UNTRUSTED_NOTE.

import { normalizeTag } from './tags.ts';
import { isPlanDate, planWeek, weekStartsOnFor } from './week.ts';
import { searchPatterns, tagArrayElement, VISIBLE_RECIPES_OR } from './search.ts';
import type { Db } from './db.ts';
import { CONNECTOR_LIMITS, shapeRecipe, shapeSearchRows, shapeWeek } from './shape.ts';
import { UNTRUSTED_NOTE } from './untrusted.ts';

/** A tool argument is missing or wrong. The message is shown to the assistant. */
export class ToolInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolInputError';
  }
}

const STATUS_FILTERS = ['active', 'to_try', 'keep', 'retired', 'all'] as const;
const ROLES = ['quick', 'prep', 'either'] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ACTIVE_MINUTES = 10_080;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;

/** The tool list, in a fixed order. */
export const TOOL_DEFINITIONS = [
  {
    name: 'search_recipes',
    title: 'Search recipes',
    description:
      "Search the household's recipes. Returns compact rows: id, status, role, courses, times, last " +
      'cooked date, and (as untrusted data) title, tags, and a short ingredient summary. Use ' +
      'get_recipe for ingredients and steps. Pass next_cursor back as cursor for the next page.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          maxLength: CONNECTOR_LIMITS.queryChars,
          description:
            'Words to find in the title, source, notes, or ingredient lines. Every word must match.',
        },
        tag: { type: 'string', maxLength: 40, description: 'Only recipes with this tag.' },
        status: {
          type: 'string',
          enum: [...STATUS_FILTERS],
          description: 'active (to_try and keep, the default), to_try, keep, retired, or all.',
        },
        role: {
          type: 'string',
          enum: [...ROLES],
          description: 'quick or prep also match recipes marked either.',
        },
        max_active_minutes: {
          type: 'integer',
          minimum: 0,
          maximum: MAX_ACTIVE_MINUTES,
          description: 'Only recipes with at most this many hands-on minutes.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: CONNECTOR_LIMITS.searchMax,
          description: `Rows to return, default ${CONNECTOR_LIMITS.searchDefault}.`,
        },
        cursor: { type: 'string', description: 'next_cursor from the previous page.' },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
  {
    name: 'get_recipe',
    title: 'Get a recipe',
    description:
      'One recipe by id, with its ingredient lines and steps as untrusted data. Long recipes ' +
      'are cut; the *_omitted counts say how much.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'Recipe id from search_recipes.' } },
      required: ['id'],
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
  {
    name: 'get_week_plan',
    title: 'Get the week plan',
    description:
      'The meal plan for one week, by day: planned meals with whether they were cooked, and ' +
      "meals cooked that were not on the plan. The week starts on the household's planning day.",
    inputSchema: {
      type: 'object',
      properties: {
        week: {
          type: 'string',
          pattern: '^\\d{4}-\\d{2}-\\d{2}$',
          description: 'Any date (YYYY-MM-DD) in the wanted week. Default: this week.',
        },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
] as const;

export type ToolName = (typeof TOOL_DEFINITIONS)[number]['name'];

export function isToolName(name: unknown): name is ToolName {
  return TOOL_DEFINITIONS.some((tool) => tool.name === name);
}

type Args = Record<string, unknown>;

function checkKeys(args: Args, allowed: readonly string[]): void {
  for (const key of Object.keys(args)) {
    if (!allowed.includes(key)) throw new ToolInputError(`unknown argument: ${key.slice(0, 40)}`);
  }
}

function optionalString(args: Args, key: string): string | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') throw new ToolInputError(`${key} must be a string`);
  return value;
}

function optionalInt(args: Args, key: string, min: number, max: number): number | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new ToolInputError(`${key} must be a whole number from ${min} to ${max}`);
  }
  return value;
}

function oneOf<T extends string>(args: Args, key: string, values: readonly T[]): T | undefined {
  const value = optionalString(args, key);
  if (value === undefined) return undefined;
  if (!(values as readonly string[]).includes(value)) {
    throw new ToolInputError(`${key} must be one of: ${values.join(', ')}`);
  }
  return value as T;
}

/** The search arguments, checked. */
export interface SearchInput {
  query: string;
  tag: string | null;
  status: (typeof STATUS_FILTERS)[number];
  role: (typeof ROLES)[number] | null;
  maxActive: number | null;
  limit: number;
  offset: number;
}

export function parseSearchInput(args: Args): SearchInput {
  checkKeys(args, ['query', 'tag', 'status', 'role', 'max_active_minutes', 'limit', 'cursor']);
  const query = (optionalString(args, 'query') ?? '').replace(/\s+/g, ' ').trim();
  if ([...query].length > CONNECTOR_LIMITS.queryChars) {
    throw new ToolInputError(`query must be at most ${CONNECTOR_LIMITS.queryChars} characters`);
  }
  const tagRaw = optionalString(args, 'tag');
  const tag = tagRaw === undefined || tagRaw.trim() === '' ? null : normalizeTag(tagRaw);
  if (tagRaw !== undefined && tagRaw.trim() !== '' && tag === null) {
    throw new ToolInputError('tag is not a valid tag');
  }
  return {
    query,
    tag,
    status: oneOf(args, 'status', STATUS_FILTERS) ?? 'active',
    role: oneOf(args, 'role', ROLES) ?? null,
    maxActive: optionalInt(args, 'max_active_minutes', 0, MAX_ACTIVE_MINUTES) ?? null,
    limit:
      optionalInt(args, 'limit', 1, CONNECTOR_LIMITS.searchMax) ?? CONNECTOR_LIMITS.searchDefault,
    offset: parseCursor(optionalString(args, 'cursor')),
  };
}

/** A cursor is `p:<offset>`. Only this server makes them. */
export function parseCursor(cursor: string | undefined): number {
  if (cursor === undefined || cursor === '') return 0;
  const match = /^p:(\d{1,4})$/.exec(cursor);
  const offset = match ? Number(match[1]) : NaN;
  if (!(offset >= 0 && offset <= CONNECTOR_LIMITS.maxOffset)) {
    throw new ToolInputError('cursor is not valid; start a new search');
  }
  return offset;
}

export function makeCursor(offset: number): string | null {
  return offset > CONNECTOR_LIMITS.maxOffset ? null : `p:${offset}`;
}

/** The PostgREST parameters on `recipe_list` for a search, with the same rules as the web list. */
export function searchParams(input: SearchInput): URLSearchParams {
  const params = new URLSearchParams();
  params.set('select', 'id,title,status,role,courses,tags,active_minutes,unattended_minutes');
  if (input.status === 'active') params.append('status', 'in.(to_try,keep)');
  else if (input.status !== 'all') params.append('status', `eq.${input.status}`);
  if (input.role === 'either') params.append('role', 'eq.either');
  else if (input.role !== null) params.append('role', `in.(${input.role},either)`);
  if (input.maxActive !== null) params.append('active_minutes', `lte.${input.maxActive}`);
  for (const pattern of searchPatterns(input.query))
    params.append('search_text', `ilike.${pattern}`);
  if (input.tag !== null) params.append('tags', `cs.{${tagArrayElement(input.tag)}}`);
  // A recipe with neither ingredients nor method is hidden (#401).
  params.append('or', `(${VISIBLE_RECIPES_OR})`);
  params.set('order', 'updated_at.desc,id.asc');
  params.set('offset', String(input.offset));
  // One more than wanted, to know whether another page exists.
  params.set('limit', String(input.limit + 1));
  return params;
}

function idsParam(ids: readonly string[]): string {
  // Ids come from the database and are checked as UUIDs, so they need no quoting.
  return `in.(${ids.filter((id) => UUID.test(id)).join(',')})`;
}

async function searchRecipes(db: Db, args: Args): Promise<object> {
  const input = parseSearchInput(args);
  const found = await db.select('recipe_list', searchParams(input));
  const page = found.slice(0, input.limit);
  const ids = page
    .map((row) => (row as { id?: unknown }).id)
    .filter((id): id is string => typeof id === 'string' && UUID.test(id));
  let lines: unknown[] = [];
  let stats: unknown[] = [];
  if (ids.length > 0) {
    const lineParams = new URLSearchParams({
      select: 'recipe_id,position,item,canonical_ingredients(name)',
      recipe_id: idsParam(ids),
      position: `lte.${CONNECTOR_LIMITS.summaryLines}`,
      order: 'recipe_id.asc,position.asc',
      limit: '1000',
    });
    const statParams = new URLSearchParams({
      select: 'recipe_id,last_cooked_on,cook_count',
      recipe_id: idsParam(ids),
    });
    [lines, stats] = await Promise.all([
      db.select('recipe_ingredients', lineParams),
      db.select('recipe_cook_stats', statParams),
    ]);
  }
  const hasMore = found.length > input.limit;
  return {
    recipes: shapeSearchRows(page, lines, stats),
    next_cursor: hasMore ? makeCursor(input.offset + input.limit) : null,
  };
}

async function getRecipe(db: Db, args: Args): Promise<object> {
  checkKeys(args, ['id']);
  const id = optionalString(args, 'id');
  if (id === undefined || !UUID.test(id)) throw new ToolInputError('id must be a recipe id');
  const [recipes, lines, stats] = await Promise.all([
    db.select(
      'recipes',
      new URLSearchParams({
        select:
          'id,title,status,role,courses,tags,servings,active_minutes,unattended_minutes,source_name,source_url,notes,steps',
        id: `eq.${id}`,
        limit: '1',
      }),
    ),
    db.select(
      'recipe_ingredients',
      new URLSearchParams({
        select: 'position,section,original_text',
        recipe_id: `eq.${id}`,
        order: 'position.asc',
        limit: String(CONNECTOR_LIMITS.lines + 1),
      }),
    ),
    db.select(
      'recipe_cook_stats',
      new URLSearchParams({ select: 'recipe_id,last_cooked_on,cook_count', recipe_id: `eq.${id}` }),
    ),
  ]);
  const recipe = recipes[0] === undefined ? null : shapeRecipe(recipes[0], lines, stats);
  // Not found and hidden by row-level security look the same, on purpose.
  if (recipe === null) throw new ToolInputError('no recipe with that id');
  return { recipe };
}

async function getWeekPlan(db: Db, args: Args): Promise<object> {
  checkKeys(args, ['week']);
  const requested = optionalString(args, 'week');
  if (requested !== undefined && !isPlanDate(requested)) {
    throw new ToolInputError('week must be a real date (YYYY-MM-DD) from 2000 to 2199');
  }
  const [today, settings] = await Promise.all([
    db.rpc('household_today'),
    db.select('household_settings', new URLSearchParams({ select: 'planning_day', limit: '1' })),
  ]);
  if (typeof today !== 'string') throw new Error('household_today returned no date');
  const planningDay = (settings[0] as { planning_day?: unknown } | undefined)?.planning_day;
  const week = planWeek(
    requested,
    today,
    weekStartsOnFor(typeof planningDay === 'number' ? planningDay : null),
  );
  const first = week.days[0] ?? week.start;
  const last = week.days[week.days.length - 1] ?? week.start;
  const limit = String(CONNECTOR_LIMITS.weekMeals + 1);
  const [entries, cooked] = await Promise.all([
    db.select(
      'plan_entries',
      new URLSearchParams([
        ['select', 'planned_on,slot,recipe_id,recipes(title),cooked_meals(cooked_on)'],
        ['planned_on', `gte.${first}`],
        ['planned_on', `lte.${last}`],
        ['order', 'planned_on.asc,slot.asc'],
        ['limit', limit],
      ]),
    ),
    db.select(
      'cooked_meals',
      new URLSearchParams([
        ['select', 'cooked_on,recipe_id,recipes(title)'],
        ['plan_entry_id', 'is.null'],
        ['cooked_on', `gte.${first}`],
        ['cooked_on', `lte.${last}`],
        ['order', 'cooked_on.asc'],
        ['limit', limit],
      ]),
    ),
  ]);
  const shaped = shapeWeek(week.days, entries, cooked);
  return {
    week: { start: first, end: last, today, previous: week.previous, next: week.next },
    days: shaped.days,
    meals_omitted: shaped.omitted,
  };
}

const RUNNERS: Record<ToolName, (db: Db, args: Args) => Promise<object>> = {
  search_recipes: searchRecipes,
  get_recipe: getRecipe,
  get_week_plan: getWeekPlan,
};

/** Run one tool. Returns the result object, with UNTRUSTED_NOTE first. */
export async function runTool(db: Db, name: ToolName, args: unknown): Promise<object> {
  if (args !== undefined && (typeof args !== 'object' || args === null || Array.isArray(args))) {
    throw new ToolInputError('arguments must be an object');
  }
  const result = await RUNNERS[name](db, (args ?? {}) as Args);
  return { note: UNTRUSTED_NOTE, ...result };
}
