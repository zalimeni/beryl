import { describe, expect, it } from 'vitest';
import {
  groupSharedIngredients,
  parseSharedRecipe,
  sharedSource,
  sharedSummary,
  type SharedRecipe,
} from './shared-recipe';

const base: SharedRecipe = {
  title: 'Pie',
  sourceName: null,
  sourceUrl: null,
  servings: null,
  activeMinutes: null,
  unattendedMinutes: null,
  tags: [],
  steps: [],
  notes: null,
  ingredients: [],
};

describe('parseSharedRecipe', () => {
  it.each([
    ['null', null],
    ['a string', 'x'],
    ['an array', []],
    ['no title', { steps: ['a'] }],
    ['a title that is not text', { title: 4 }],
  ])('%s is not a recipe', (_name, raw) => {
    expect(parseSharedRecipe(raw)).toBeNull();
  });

  it('reads the fields, drops what it does not know, and ignores wrong types', () => {
    const parsed = parseSharedRecipe({
      title: 'Pie',
      id: 'secret',
      status: 'keep',
      source_name: 'Gran',
      source_url: 7,
      servings: 4,
      active_minutes: 'ten',
      tags: ['a', 3, 'b'],
      steps: 'nope',
      notes: 'Note',
      ingredients: [{ section: null, text: '2 eggs' }, { text: 5 }, 'x', null],
    });
    expect(parsed).toEqual({
      ...base,
      sourceName: 'Gran',
      servings: 4,
      tags: ['a', 'b'],
      notes: 'Note',
      ingredients: [{ section: null, text: '2 eggs' }],
    });
    expect(JSON.stringify(parsed)).not.toContain('secret');
  });
});

describe('sharedSummary', () => {
  it.each([
    [{}, ''],
    [{ servings: 4 }, 'Serves 4'],
    [
      { servings: 4, activeMinutes: 15, unattendedMinutes: 90 },
      'Serves 4 · 15 min prep · 1 h 30 min cook',
    ],
    [{ unattendedMinutes: 25 }, '25 min cook'],
  ])('%j', (fields, expected) => {
    expect(sharedSummary({ ...base, ...fields })).toBe(expected);
  });
});

describe('sharedSource', () => {
  it.each([
    [{}, null],
    [{ sourceName: 'Gran' }, { label: 'Gran', href: null }],
    [
      { sourceUrl: 'https://www.example.test/x' },
      { label: 'example.test', href: 'https://www.example.test/x' },
    ],
    [
      { sourceName: 'Site', sourceUrl: 'javascript:alert(1)' },
      { label: 'Site', href: null },
    ],
    [
      { sourceName: 'Site', sourceUrl: 'data:text/html,x' },
      { label: 'Site', href: null },
    ],
  ])('%j', (fields, expected) => {
    expect(sharedSource({ ...base, ...fields })).toEqual(expected);
  });
});

describe('groupSharedIngredients', () => {
  it('groups neighbours by section', () => {
    expect(
      groupSharedIngredients([
        { section: null, text: 'a' },
        { section: null, text: 'b' },
        { section: 'sauce', text: 'c' },
        { section: null, text: 'd' },
      ]),
    ).toEqual([
      { section: null, lines: ['a', 'b'] },
      { section: 'sauce', lines: ['c'] },
      { section: null, lines: ['d'] },
    ]);
  });
});
