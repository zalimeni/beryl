import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderCatalogJson } from './json';
import { STARTER_CATALOG } from './starter-catalog';
import {
  CATALOG_GROWTH_MIGRATIONS,
  STARTER_CATALOG_MIGRATION,
  parseStarterCatalogSql,
} from './starter-catalog-sql';

describe('renderCatalogJson', () => {
  const read = (file: string): string =>
    readFileSync(fileURLToPath(new URL(`../../../../${file}`, import.meta.url)), 'utf8');
  const sql = read(STARTER_CATALOG_MIGRATION);
  const entries = JSON.parse(renderCatalogJson(sql)) as { name: string; aliases: string[] }[];

  it('holds every starter ingredient with exactly its name and aliases', () => {
    expect(entries.slice(0, STARTER_CATALOG.length)).toEqual(
      STARTER_CATALOG.map(({ name, aliases }) => ({ name, aliases: [...aliases] })),
    );
  });

  it('with only the starter migration, holds nothing else', () => {
    expect(entries).toHaveLength(STARTER_CATALOG.length);
  });

  it('adds the growth migrations after the starter catalog', () => {
    const growth = CATALOG_GROWTH_MIGRATIONS.map(read);
    const merged = JSON.parse(renderCatalogJson(sql, ...growth)) as typeof entries;
    const names = merged.map((entry) => entry.name);
    expect(new Set(names).size).toBe(names.length);
    expect(merged.length).toBeGreaterThan(STARTER_CATALOG.length);
    expect(merged.slice(0, STARTER_CATALOG.length).map((e) => e.name)).toEqual(
      STARTER_CATALOG.map((e) => e.name),
    );
    // Starter aliases are kept; growth only adds.
    merged.slice(0, STARTER_CATALOG.length).forEach((entry, i) => {
      expect(entry.aliases.slice(0, STARTER_CATALOG[i]!.aliases.length)).toEqual([
        ...STARTER_CATALOG[i]!.aliases,
      ]);
    });
  });

  it('attaches growth aliases to earlier ingredients and skips names that exist', () => {
    const growth = `insert into x
select 1
from (
  values
    ('onion', 'vegetable', 'long_life', '{}'),
    ('farro', 'grain', 'staple', '{}')
) as v (name, food_group, shelf_life_class, grams_per_unit)
insert into y
select 1
from (
  values
    ('onion', 'brown onion again'),
    ('farro', 'pearled farro')
) as v (canonical, alias)
`;
    const base = parseStarterCatalogSql(sql);
    const merged = parseStarterCatalogSql(growth, base);
    expect(merged).toHaveLength(base.length + 1);
    expect(merged.find((e) => e.name === 'onion')?.aliases).toContain('brown onion again');
    expect(merged.at(-1)).toMatchObject({ name: 'farro', aliases: ['pearled farro'] });
    // The base entries are not changed in place.
    expect(base.find((e) => e.name === 'onion')?.aliases).not.toContain('brown onion again');
  });
});
