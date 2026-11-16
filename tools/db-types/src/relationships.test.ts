import { describe, expect, it } from 'vitest';
import { buildRelationships, type ForeignKey, type ViewColumns } from './relationships';

// lines (oid 2) reference recipes (oid 1). View v_lines (oid 10) exposes
// lines.recipe_id; view v_recipes (oid 11) exposes recipes.id; view v_v
// (oid 12) reads v_lines.
const key: ForeignKey = {
  name: 'lines_recipe_id_fkey',
  relation: '2',
  columns: [{ num: 2, name: 'recipe_id' }],
  referenced: '1',
  referencedName: 'recipes',
  referencedColumns: [{ num: 1, name: 'id' }],
  isOneToOne: false,
};
const tables = new Map([
  ['1', 'recipes'],
  ['2', 'lines'],
]);
const views: ViewColumns[] = [
  {
    oid: '10',
    name: 'v_lines',
    columns: [{ num: 1, name: 'rid' }],
    origins: new Map([[1, { relation: '2', column: 2 }]]),
  },
  {
    oid: '11',
    name: 'v_recipes',
    columns: [{ num: 1, name: 'id' }],
    origins: new Map([[1, { relation: '1', column: 1 }]]),
  },
  {
    oid: '12',
    name: 'v_v',
    columns: [{ num: 1, name: 'r' }],
    origins: new Map([[1, { relation: '10', column: 1 }]]),
  },
  { oid: '13', name: 'v_none', columns: [{ num: 1, name: 'x' }], origins: new Map() },
];

describe('buildRelationships', () => {
  const result = buildRelationships([key], tables, views);
  const summary = (name: string): string[] =>
    (result.get(name) ?? []).map(
      (r) => `${r.columns.join()} -> ${r.referencedRelation}.${r.referencedColumns.join()}`,
    );

  it.each<[string, string[]]>([
    ['lines', ['recipe_id -> recipes.id', 'recipe_id -> v_recipes.id']],
    ['v_lines', ['rid -> recipes.id', 'rid -> v_recipes.id']],
    ['v_v', ['r -> recipes.id', 'r -> v_recipes.id']],
    ['recipes', []],
    ['v_none', []],
  ])('gives %s its relationships', (name, expected) => {
    expect(summary(name)).toEqual(expected);
  });

  it('skips keys from relations outside the schema', () => {
    expect(buildRelationships([{ ...key, relation: '99' }], tables, views).size).toBe(0);
  });
});
