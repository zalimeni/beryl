import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BUY_AS_MIGRATION } from './buy-as-sql';
import { CATALOG_GROWTH_MIGRATIONS, STARTER_CATALOG_MIGRATION } from './starter-catalog-sql';
import {
  CATALOG_ALIAS_MIGRATIONS,
  STARTER_TABLES_MIGRATION,
  mergeStarterList,
  parseAliasOnlySql,
  renderStarterTablesSql,
} from './starter-tables-sql';

const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const read = (file: string): string => readFileSync(join(repoRoot, file), 'utf8');

const head = readFileSync(new URL('./starter-tables.sql', import.meta.url), 'utf8');
const resetFunction = readFileSync(new URL('./reset-function.sql', import.meta.url), 'utf8');

const rows = () =>
  mergeStarterList(
    read(STARTER_CATALOG_MIGRATION),
    CATALOG_GROWTH_MIGRATIONS.map(read),
    CATALOG_ALIAS_MIGRATIONS.map(read),
    read(BUY_AS_MIGRATION),
  );

describe('starter tables migration', () => {
  it('matches the generated SQL', () => {
    // When this fails, run `pnpm --filter @beryl/core catalog:starter-tables`.
    // Once the migration has merged, do not regenerate it: add a new migration.
    expect(read(STARTER_TABLES_MIGRATION)).toBe(
      renderStarterTablesSql(rows(), head, resetFunction),
    );
  });

  it('holds the whole catalog, with buy-as kinds and the orange pepper aliases', () => {
    const list = rows();
    expect(list.length).toBe(676);
    expect(list.find((r) => r.name === 'salt')?.buyAs).toBe('pantry');
    expect(list.find((r) => r.name === 'bell pepper')?.aliases).toContain('orange pepper');
    const aliases = list.flatMap((r) => r.aliases);
    expect(new Set(aliases).size).toBe(aliases.length);
  });
});

describe('parseAliasOnlySql', () => {
  it.each([
    ['one row', "    ('a', 'b')\n", [['a', 'b']]],
    ['an apostrophe', "    ('a', 'it''s'),\n", [['a', "it's"]]],
    ['no rows', 'select 1;', []],
  ])('reads %s', (_label, sql, expected) => {
    expect(parseAliasOnlySql(sql)).toEqual(expected);
  });
});
