// The connector's recipe tools must hold a recipe to the editor's rules and
// read its lines as the editor does. This compares the two on the same
// inputs, so a change to one fails here until the other follows.

import { runTool, type Db } from '@beryl/core';
import { describe, expect, it } from 'vitest';
import { buildIndex, buildIngredientRows } from '../recipes/build-rows';
import { splitSteps } from '../recipes/steps';
import { emptyValues, parseRecipeForm, type RecipeFormValues } from '../recipes/validate';

const ONION = 'bbbbbbbb-0000-4000-8000-000000000001';
const ID = 'cccccccc-0000-4000-8000-000000000001';
const catalog = [{ id: ONION, name: 'onion', aliases: ['brown onion'] }];

/** What `create_recipe` sends to `save_recipe`, or null when it refuses. */
async function sent(args: object) {
  let saved: { recipe: Record<string, unknown>; ingredients: unknown } | null = null;
  const db: Db = {
    select: async (table) =>
      table === 'canonical_ingredients'
        ? catalog.map(({ id, name, aliases }) => ({
            id,
            name,
            ingredient_aliases: aliases.map((alias) => ({ alias })),
          }))
        : [],
    rpc: async (_fn, rpcArgs) => {
      saved = rpcArgs as unknown as NonNullable<typeof saved>;
      return ID;
    },
  };
  try {
    await runTool(db, 'create_recipe', args);
  } catch {
    return null;
  }
  return saved as { recipe: Record<string, unknown>; ingredients: unknown } | null;
}

const form = (values: Partial<RecipeFormValues>) =>
  parseRecipeForm({ ...emptyValues, title: 'Soup', ...values });

describe('connector create_recipe and the recipe editor', () => {
  it('orders courses as the editor does', async () => {
    const courses = ['component', 'side', 'main'];
    const saved = await sent({ title: 'Soup', ingredients: ['salt'], steps: [], courses });
    const parsed = form({ courses: courses.join(',') });
    if (!parsed.ok || saved === null) throw new Error('refused');
    expect(saved.recipe['courses']).toEqual(parsed.data.courses);
  });

  it('reads the lines, steps, tags, and courses the same way', async () => {
    const ingredients = [
      'Sauce:',
      '2 brown onions, sliced',
      '1 1/2 cups stock or water',
      'all of the sauce',
      'Ingredients:',
      'salt',
    ];
    const steps = ['1. Fry.', 'Step 2: Simmer for 20 minutes.'];
    const tags = ['Dinner', 'Weeknight  Soup', 'sauce'];
    const saved = await sent({ title: 'Soup', ingredients, steps, tags, courses: ['side'] });
    const parsed = form({
      ingredients: ingredients.join('\n'),
      steps: steps.join('\n'),
      tags: tags.join(', '),
      courses: 'side',
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || saved === null) throw new Error('refused');
    expect(saved.ingredients).toEqual(
      buildIngredientRows(parsed.data.ingredients, buildIndex(catalog)),
    );
    expect(saved.recipe).toMatchObject({
      title: parsed.data.title,
      steps: splitSteps(parsed.data.steps),
      tags: parsed.data.tags,
      courses: parsed.data.courses,
      role: parsed.data.role,
      status: parsed.data.status,
    });
  });

  it.each([
    ['a long title', { title: 'a'.repeat(201) }, { title: 'a'.repeat(201) }],
    ['a blank title', { title: ' ' }, { title: ' ' }],
    ['no servings', { servings: 0 }, { servings: '0' }],
    ['too many servings', { servings: 1001 }, { servings: '1001' }],
    ['too many minutes', { active_minutes: 10_081 }, { activeMinutes: '10081' }],
    ['long notes', { notes: 'a'.repeat(10_001) }, { notes: 'a'.repeat(10_001) }],
    ['a long source name', { source_name: 'a'.repeat(201) }, { sourceName: 'a'.repeat(201) }],
    ['a bad address', { source_url: 'ftp://x.example' }, { sourceUrl: 'ftp://x.example' }],
    ['a long tag', { tags: ['a'.repeat(41)] }, { tags: 'a'.repeat(41) }],
    [
      'too many tags',
      { tags: Array.from({ length: 21 }, (_, i) => `t${i}`) },
      { tags: Array.from({ length: 21 }, (_, i) => `t${i}`).join(',') },
    ],
    [
      'too many lines',
      { ingredients: Array(301).fill('salt') },
      { ingredients: Array(301).fill('salt').join('\n') },
    ],
  ])('both refuse %s', async (_name, tool, editor) => {
    expect(await sent({ title: 'Soup', ingredients: ['salt'], steps: [], ...tool })).toBeNull();
    expect(form(editor).ok).toBe(false);
  });

  it.each([
    ['the longest title', { title: 'a'.repeat(200) }, { title: 'a'.repeat(200) }],
    [
      '20 tags and a course tag',
      {
        tags: [...Array.from({ length: 20 }, (_, i) => `t${i}`), 'dinner'],
      },
      { tags: [...Array.from({ length: 20 }, (_, i) => `t${i}`), 'dinner'].join(',') },
    ],
  ])('both accept %s', async (_name, tool, editor) => {
    expect(await sent({ title: 'Soup', ingredients: ['salt'], steps: [], ...tool })).not.toBeNull();
    expect(form(editor).ok).toBe(true);
  });
});

/** The change `update_recipe` sends to the database, or null when it refuses. */
async function changeOf(args: object, courses: string[] = []) {
  let change: Record<string, unknown> | null = null;
  const db: Db = {
    select: async () => [{ courses }],
    rpc: async (_fn, rpcArgs) => {
      change = (rpcArgs as { changes: Record<string, unknown>[] }).changes[0]!;
      return [];
    },
  };
  try {
    await runTool(db, 'update_recipe', { id: ID, ...args });
  } catch {
    return null;
  }
  return change as Record<string, unknown> | null;
}

describe('connector update_recipe and the recipe editor', () => {
  it('cleans each field the same way', async () => {
    const change = await changeOf({
      title: '  Leek soup ',
      notes: ' Good\r\ncold. ',
      tags: ['Supper', 'Winter  Warmer', 'winter warmer'],
      courses: ['side'],
      status: 'keep',
      servings: 6,
      active_minutes: 0,
      unattended_minutes: 45,
    });
    const parsed = form({
      title: '  Leek soup ',
      notes: ' Good\ncold. ',
      tags: 'Supper,Winter  Warmer,winter warmer',
      courses: 'side',
      status: 'keep',
      servings: '6',
      activeMinutes: '0',
      unattendedMinutes: '45',
    });
    if (!parsed.ok || change === null) throw new Error('refused');
    const { data } = parsed;
    expect(change).toEqual({
      id: ID,
      title: data.title,
      notes: data.notes,
      tags: data.tags,
      courses: data.courses,
      status: data.status,
      servings: data.servings,
      active_minutes: data.activeMinutes,
      unattended_minutes: data.unattendedMinutes,
    });
  });

  it.each([
    ['a long title', { title: 'a'.repeat(201) }, { title: 'a'.repeat(201) }],
    ['a blank title', { title: ' ' }, { title: ' ' }],
    ['long notes', { notes: 'a'.repeat(10_001) }, { notes: 'a'.repeat(10_001) }],
    ['a long tag', { tags: ['a'.repeat(41)] }, { tags: 'a'.repeat(41) }],
    ['no servings', { servings: 0 }, { servings: '0' }],
    ['too many minutes', { unattended_minutes: 10_081 }, { unattendedMinutes: '10081' }],
    ['an unknown course', { courses: ['starter'] }, { courses: 'starter' }],
  ])('both refuse %s', async (_name, tool, editor) => {
    expect(await changeOf(tool)).toBeNull();
    expect(form(editor).ok).toBe(false);
  });
});
