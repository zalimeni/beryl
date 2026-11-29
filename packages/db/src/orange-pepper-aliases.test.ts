import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMigratedDb, migrationsDir } from './migrated-db';

const MIGRATION = '20261129140000_orange_pepper_aliases.sql';

let db: PGlite;
let sql: string;

beforeAll(async () => {
  sql = await readFile(join(migrationsDir, MIGRATION), 'utf8');
  db = await createMigratedDb();
}, 60_000);

afterAll(async () => {
  await db.close();
});

async function owner(alias: string): Promise<string | null> {
  const { rows } = await db.query<{ name: string }>(
    `select ci.name from public.ingredient_aliases ia
     join public.canonical_ingredients ci on ci.id = ia.canonical_ingredient_id
     where ia.alias = $1`,
    [alias],
  );
  return rows[0]?.name ?? null;
}

describe('orange pepper aliases (issue #439)', () => {
  it.each([
    ['orange pepper', 'bell pepper'],
    ['orange bell pepper', 'bell pepper'],
    ['orange capsicum', 'bell pepper'],
    ['red pepper', 'red bell pepper'],
    ['green pepper', 'green bell pepper'],
    ['yellow pepper', 'yellow bell pepper'],
    ['sweet pepper', 'bell pepper'],
    ['capsicum', 'bell pepper'],
    ['pepper', 'black pepper'],
  ])('%s belongs to %s', async (alias, name) => {
    expect(await owner(alias)).toBe(name);
  });

  it('is a no-op when applied again', async () => {
    const count = () =>
      db.query<{ n: number }>('select count(*)::int as n from public.ingredient_aliases');
    const before = (await count()).rows[0]!.n;
    await db.exec(sql);
    expect((await count()).rows[0]!.n).toBe(before);
  });
});
