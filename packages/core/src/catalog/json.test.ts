import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderCatalogJson } from './json';
import { STARTER_CATALOG } from './starter-catalog';
import { STARTER_CATALOG_MIGRATION } from './starter-catalog-sql';

describe('renderCatalogJson', () => {
  const sql = readFileSync(
    fileURLToPath(new URL(`../../../../${STARTER_CATALOG_MIGRATION}`, import.meta.url)),
    'utf8',
  );
  const entries = JSON.parse(renderCatalogJson(sql)) as { name: string; aliases: string[] }[];

  it('holds every starter ingredient with exactly its name and aliases', () => {
    expect(entries).toEqual(
      STARTER_CATALOG.map(({ name, aliases }) => ({ name, aliases: [...aliases] })),
    );
  });
});
