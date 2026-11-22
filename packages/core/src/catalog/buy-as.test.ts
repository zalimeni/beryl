import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BUY_AS_KINDS, BUY_AS_STARTER } from './buy-as';
import { BUY_AS_MIGRATION, parseBuyAsSql, renderBuyAsSql } from './buy-as-sql';
import {
  CATALOG_GROWTH_MIGRATIONS,
  STARTER_CATALOG_MIGRATION,
  parseStarterCatalogSql,
} from './starter-catalog-sql';

const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));

async function catalog() {
  let built = parseStarterCatalogSql(
    await readFile(join(repoRoot, STARTER_CATALOG_MIGRATION), 'utf8'),
  );
  for (const file of CATALOG_GROWTH_MIGRATIONS) {
    built = parseStarterCatalogSql(await readFile(join(repoRoot, file), 'utf8'), built);
  }
  return built;
}

describe('starter buy-as list', () => {
  it.each(BUY_AS_STARTER.map(([name, kind]) => [name, kind] as const))(
    '%s is a catalog name with a valid kind (%s)',
    async (name, kind) => {
      const names = new Set((await catalog()).map((entry) => entry.name));
      expect(names.has(name)).toBe(true);
      expect(BUY_AS_KINDS).toContain(kind);
    },
  );

  it('lists no name twice', () => {
    const names = BUY_AS_STARTER.map(([name]) => name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('leaves every row of the food group other out', async () => {
    const listed = new Set(BUY_AS_STARTER.map(([name]) => name));
    const other = (await catalog()).filter((entry) => entry.foodGroup === 'other');
    expect(other.length).toBeGreaterThan(0);
    expect(other.filter((entry) => listed.has(entry.name))).toEqual([]);
  });

  it.each([
    ['salt', 'pantry'],
    ['cumin', 'pantry'],
    ['milk', 'whole'],
    ['egg', 'whole'],
    ['butter', 'whole'],
    ['cilantro', 'measured'],
    ['carrot', 'measured'],
  ])('gives %s the kind %s', (name, kind) => {
    expect(BUY_AS_STARTER.find(([listed]) => listed === name)?.[1]).toBe(kind);
  });
});

describe('starter buy-as migration', () => {
  it('matches the generated SQL', async () => {
    const actual = await readFile(join(repoRoot, BUY_AS_MIGRATION), 'utf8');
    // When this fails, run `pnpm --filter @beryl/core catalog:buy-as`. Once the
    // migration has merged, do not regenerate it: add a new migration.
    expect(actual).toBe(renderBuyAsSql(BUY_AS_STARTER));
  });

  it('reads back to the same list', () => {
    expect(parseBuyAsSql(renderBuyAsSql(BUY_AS_STARTER))).toEqual(BUY_AS_STARTER);
  });

  it('only fills a null kind and touches nothing else', () => {
    const sql = renderBuyAsSql(BUY_AS_STARTER).replace(/^--.*$/gm, '');
    expect(sql).toContain('and ci.buy_as is null');
    expect(sql.match(/^update /gm)).toHaveLength(1);
    expect(sql).not.toMatch(/\b(?:delete|insert|grant|revoke|policy|truncate)\b/i);
  });

  it.each([
    ['an apostrophe', "bird's eye", 'measured'],
    ['a plain name', 'salt', 'pantry'],
  ] as const)('round-trips %s', (_label, name, kind) => {
    expect(parseBuyAsSql(renderBuyAsSql([[name, kind]]))).toEqual([[name, kind]]);
  });

  it.each([
    ['no values list', 'select 1;', /expected a values list/],
    [
      'a row it cannot read',
      renderBuyAsSql([['a', 'pantry']]).replace("('a', 'pantry')", '(1, 2)'),
      /cannot read buy-as row/,
    ],
  ])('throws on %s', (_label, sql, error) => {
    expect(() => parseBuyAsSql(sql)).toThrow(error);
  });
});
