import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildCatalogIndex, matchWithIndex } from '../ingredients/match';
import { STARTER_CATALOG } from './starter-catalog';

const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const names = STARTER_CATALOG.map((entry) => entry.name);
const aliases = STARTER_CATALOG.flatMap((entry) => entry.aliases);
const index = buildCatalogIndex(
  STARTER_CATALOG.map((entry) => ({ id: entry.name, name: entry.name, aliases: entry.aliases })),
);

/** The labels of a `create type <name> as enum (...)` in the core schema. */
async function enumLabels(type: string): Promise<string[]> {
  const sql = await readFile(
    join(repoRoot, 'supabase/migrations/20261114155249_core_schema.sql'),
    'utf8',
  );
  const body = new RegExp(`create type ${type} as enum \\(([^)]*)\\)`).exec(sql)?.[1];
  if (body === undefined) throw new Error(`no enum ${type}`);
  return [...body.matchAll(/'([a-z_]+)'/g)].map((match) => match[1] ?? '');
}

describe('STARTER_CATALOG', () => {
  it('has 400 to 600 ingredients', () => {
    expect(names.length).toBeGreaterThanOrEqual(400);
    expect(names.length).toBeLessThanOrEqual(600);
  });

  it.each([
    ['names', names],
    ['aliases', aliases],
  ])('has lowercase, trimmed, single-spaced %s', (_label, words) => {
    const bad = words.filter((word) => word !== word.toLowerCase().replace(/\s+/g, ' ').trim());
    expect(bad).toEqual([]);
  });

  it.each([
    ['names', names],
    ['aliases', aliases],
  ])('has no repeated %s', (_label, words) => {
    expect(words.filter((word, i) => words.indexOf(word) !== i)).toEqual([]);
  });

  it('has no alias that is also a name', () => {
    const nameSet = new Set(names);
    expect(aliases.filter((alias) => nameSet.has(alias))).toEqual([]);
  });

  it('gives the matcher no ambiguous key', () => {
    const ambiguous = [index.names, index.aliases, index.singulars].flatMap((map) =>
      [...map].filter(([, id]) => id === null).map(([key]) => key),
    );
    expect(ambiguous).toEqual([]);
  });

  it('matches every name and alias to its own ingredient', () => {
    const wrong = STARTER_CATALOG.flatMap((entry) =>
      [entry.name, ...entry.aliases]
        .filter((word) => matchWithIndex(word, index).id !== entry.name)
        .map((word) => `${word} -> ${entry.name}`),
    );
    expect(wrong).toEqual([]);
  });

  it('uses only labels of the database enums', async () => {
    const groups = new Set(await enumLabels('food_group'));
    const shelf = new Set(await enumLabels('shelf_life_class'));
    expect(STARTER_CATALOG.filter((entry) => !groups.has(entry.foodGroup))).toEqual([]);
    expect(STARTER_CATALOG.filter((entry) => !shelf.has(entry.shelfLife))).toEqual([]);
  });

  it.each([
    ['courgette', 'zucchini'],
    ['aubergine', 'eggplant'],
    ['coriander', 'cilantro'],
    ['fresh coriander', 'cilantro'],
    ['double cream', 'heavy cream'],
    ['plain flour', 'all-purpose flour'],
    ['spring onion', 'green onion'],
    ['icing sugar', 'powdered sugar'],
    ['bicarbonate of soda', 'baking soda'],
    ['cornflour', 'cornstarch'],
    ['rocket', 'arugula'],
    ['prawns', 'shrimp'],
    ['beef mince', 'ground beef'],
    ['tomato purée', 'tomato paste'],
    ['red chillies', 'red chili'],
    ['green chillies', 'green chili'],
    ['tomatoes', 'tomato'],
    ['rolled oats', 'rolled oat'],
    ['chives', 'chive'],
    ['pepper', null],
    ['red pepper', null],
    ['mustard', null],
  ])('matches %s to %s', (item, expected) => {
    expect(matchWithIndex(item, index).id).toBe(expected);
  });

  it('carries the weights the old seed file had, and no others', () => {
    const weighted = STARTER_CATALOG.filter((entry) => entry.gramsPerUnit !== undefined);
    expect(weighted.map((entry) => entry.name).sort()).toEqual(
      [
        'all-purpose flour',
        'almond',
        'apple',
        'banana',
        'black bean',
        'butter',
        'carrot',
        'cheddar cheese',
        'chicken breast',
        'chickpea',
        'cumin',
        'egg',
        'garlic',
        'green onion',
        'lemon',
        'milk',
        'olive oil',
        'onion',
        'pasta',
        'potato',
        'rice',
        'rolled oat',
        'salt',
        'soy sauce',
        'spinach',
        'sugar',
        'tomato',
      ].sort(),
    );
  });
});
