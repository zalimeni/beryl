import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, user, type Actor } from './rls';

// Tests for household_settings.timezone_source: the note of where an
// automatically filled time zone came from, and who may write it.

const INSUFFICIENT_PRIVILEGE = '42501';
const CHECK_VIOLATION = '23514';

const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  outsider: '00000000-0000-4000-8000-000000000000',
};

const actors: Record<string, Actor> = {
  admin: user(ids.admin),
  editor: user(ids.editor),
  outsider: user(ids.outsider),
  anon,
};

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of Object.values(ids)) await createAuthUser(db, id);
}, 60_000);

beforeEach(async () => {
  await db.exec(`
    truncate public.members cascade;
    update public.household_settings set timezone = null, timezone_source = null;
  `);
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor')`,
    [ids.admin, ids.editor],
  );
});

afterAll(async () => {
  await db.close();
});

async function fill(actor: Actor): Promise<{ rows: number } | { code: string }> {
  try {
    const result = await queryAs(
      db,
      actor,
      `update public.household_settings
         set timezone = 'Pacific/Auckland', timezone_source = 'browser'
       where timezone is null and timezone_source is null`,
    );
    return { rows: result.affectedRows ?? 0 };
  } catch (error) {
    return { code: (error as { code: string }).code };
  }
}

const stored = async () =>
  (
    await db.query<{ timezone: string | null; timezone_source: string | null }>(
      'select timezone, timezone_source from public.household_settings',
    )
  ).rows[0]!;

describe('household_settings.timezone_source', () => {
  it('ships unset', async () => {
    expect(await stored()).toEqual({ timezone: null, timezone_source: null });
  });

  it.each([
    ['admin', 1],
    ['editor', 1],
    // RLS hides the row from a non-member, so the update finds nothing.
    ['outsider', 0],
  ])('lets %s fill an empty zone: %i row(s)', async (name, rows) => {
    expect(await fill(actors[name]!)).toEqual({ rows });
    expect((await stored()).timezone_source).toBe(rows === 1 ? 'browser' : null);
  });

  it('denies anon', async () => {
    expect(await fill(anon)).toEqual({ code: INSUFFICIENT_PRIVILEGE });
  });

  it('does not touch a zone that is already set', async () => {
    await db.exec(`update public.household_settings set timezone = 'Europe/London'`);
    expect(await fill(actors.admin!)).toEqual({ rows: 0 });
    expect(await stored()).toEqual({ timezone: 'Europe/London', timezone_source: null });
  });

  it.each(['manual', '', 'Browser'])('rejects the source %j', async (value) => {
    await expect(
      db.query('update public.household_settings set timezone_source = $1', [value]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('does not fill a zone that a person cleared on purpose', async () => {
    await db.exec(`update public.household_settings set timezone_source = 'household'`);
    expect(await fill(actors.admin!)).toEqual({ rows: 0 });
    expect(await stored()).toEqual({ timezone: null, timezone_source: 'household' });
  });

  it.each(['browser', 'household'])('accepts the source %s', async (value) => {
    await db.query('update public.household_settings set timezone_source = $1', [value]);
    expect((await stored()).timezone_source).toBe(value);
  });

  it('can be cleared', async () => {
    await db.exec(`update public.household_settings set timezone_source = 'browser'`);
    await queryAs(db, actors.admin!, 'update public.household_settings set timezone_source = null');
    expect((await stored()).timezone_source).toBeNull();
  });
});
