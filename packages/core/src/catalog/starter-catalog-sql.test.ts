import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { STARTER_CATALOG } from './starter-catalog';
import {
  STARTER_CATALOG_MIGRATION,
  parseStarterCatalogSql,
  renderStarterCatalogSql,
} from './starter-catalog-sql';

const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));

describe('starter catalog migration', () => {
  it('matches the generated SQL', async () => {
    const actual = await readFile(join(repoRoot, STARTER_CATALOG_MIGRATION), 'utf8');
    // When this fails, run `pnpm --filter @beryl/core catalog:sql`. Once the
    // migration has merged, do not regenerate it: add a new migration.
    expect(actual).toBe(renderStarterCatalogSql(STARTER_CATALOG));
  });

  it('reads back to the same catalog', () => {
    expect(parseStarterCatalogSql(renderStarterCatalogSql(STARTER_CATALOG))).toEqual(
      STARTER_CATALOG,
    );
  });

  it('uses only the conflict targets of the real unique keys', () => {
    const sql = renderStarterCatalogSql(STARTER_CATALOG);
    expect(sql.match(/on conflict \([a-z_]+\) do nothing/g)).toEqual([
      'on conflict (name) do nothing',
      'on conflict (alias) do nothing',
    ]);
    expect(sql).not.toMatch(/\b(?:update|delete|grant|revoke|policy|truncate)\b/i);
  });
});

describe('renderStarterCatalogSql and parseStarterCatalogSql', () => {
  it.each([
    ['an apostrophe in a name and an alias', "za'atar", ["bird's eye"]],
    ['no aliases', 'water', []],
    ['an accent', 'crème fraîche', ['creme fraiche']],
  ])('round-trips %s', (_label, name, aliases) => {
    const catalog = [
      { name, foodGroup: 'other' as const, shelfLife: 'staple' as const, aliases },
      {
        name: 'onion',
        foodGroup: 'vegetable' as const,
        shelfLife: 'long_life' as const,
        aliases: ['brown onion'],
        gramsPerUnit: { each: 150 },
      },
    ];
    const sql = renderStarterCatalogSql(catalog);
    expect(parseStarterCatalogSql(sql)).toEqual(catalog);
  });

  it.each([
    ['no statements', 'select 1;', /two insert statements/],
    [
      'an alias of an unknown ingredient',
      renderStarterCatalogSql([
        { name: 'a', foodGroup: 'other', shelfLife: 'staple', aliases: ['b'] },
      ]).replace("('a', 'b')", "('z', 'b')"),
      /unknown ingredient/,
    ],
    [
      'a row it cannot read',
      renderStarterCatalogSql([
        { name: 'a', foodGroup: 'other', shelfLife: 'staple', aliases: [] },
      ]).replace("('a', 'other', 'staple', '{}')", '(1, 2)'),
      /cannot read ingredient row/,
    ],
  ])('throws on %s', (_label, sql, error) => {
    expect(() => parseStarterCatalogSql(sql)).toThrow(error);
  });
});
