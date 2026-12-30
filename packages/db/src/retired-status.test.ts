import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { applyMigration, createMigratedDb } from './migrated-db';

// The Retired status is gone (issue #524): the data move and the constraint.

const MIGRATION = '20261230162600_drop_retired_bulk_tags.sql';
const OLD = '2026-10-01T00:00:00.000Z';

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb({ before: MIGRATION });
  await db.query(
    `insert into public.recipes (title, status, reviewed_at, updated_at)
     values ('Old', 'retired', null, $1), ('Checked', 'retired', $1, $1),
            ('Kept', 'keep', null, $1)`,
    [OLD],
  );
  await applyMigration(db, MIGRATION);
}, 60_000);

afterAll(async () => {
  await db.close();
});

describe('the retired status', () => {
  it('moves to To try without marking a review or an edit', async () => {
    const { rows } = await db.query<{
      title: string;
      status: string;
      reviewed_at: Date | null;
      updated_at: Date;
    }>('select title, status, reviewed_at, updated_at from public.recipes order by title');
    expect(
      rows.map((row) => [
        row.title,
        row.status,
        row.reviewed_at?.toISOString() ?? null,
        row.updated_at.toISOString(),
      ]),
    ).toEqual([
      ['Checked', 'to_try', OLD, OLD],
      ['Kept', 'keep', null, OLD],
      ['Old', 'to_try', null, OLD],
    ]);
  });

  it.each([
    ['an insert', `insert into public.recipes (title, status) values ('New', 'retired')`],
    ['an update', `update public.recipes set status = 'retired'`],
  ])('is refused on %s', async (_name, sql) => {
    await expect(db.query(sql)).rejects.toMatchObject({ code: '23514' });
  });

  it('leaves the updated_at trigger on', async () => {
    await db.query(`update public.recipes set title = 'Kept again' where title = 'Kept'`);
    const { rows } = await db.query<{ updated_at: Date }>(
      `select updated_at from public.recipes where title = 'Kept again'`,
    );
    expect(rows[0]!.updated_at.toISOString()).not.toBe(OLD);
  });
});
