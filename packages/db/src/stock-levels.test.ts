import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { applyMigration, createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

// Tests for 20261129120000_stock_levels.sql (issue #436): the level on a
// stock answer, "lasts" on the catalog, and the household stock mode.

const MIGRATION = '20261129120000_stock_levels.sql';
const INSUFFICIENT_PRIVILEGE = '42501';
const NOT_NULL_VIOLATION = '23502';
const INVALID_TEXT = '22P02';

const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  outsider: '00000000-0000-4000-8000-000000000000',
};
const cumin = '20000000-0000-4000-8000-000000000001';
const actors = { admin: user(ids.admin), editor: user(ids.editor), outsider: user(ids.outsider) };

type Row = Record<string, unknown>;

describe('the migration keeps old answers meaningful', () => {
  let old: PGlite;

  beforeAll(async () => {
    old = await createMigratedDb({ before: MIGRATION });
    await old.query(
      `insert into public.canonical_ingredients (id, name) values ($1, 'test spice')`,
      [cumin],
    );
    await old.query(
      `insert into public.pantry_checks (canonical_ingredient_id, have) values ($1, true), ($1, false)`,
      [cumin],
    );
    await applyMigration(old, MIGRATION);
  }, 60_000);

  afterAll(async () => {
    await old.close();
  });

  it('turns have into some and need into out', async () => {
    const { rows } = await old.query<{ level: string }>(
      'select level from public.pantry_checks order by level',
    );
    expect(rows.map((r) => r.level)).toEqual(['some', 'out']);
  });

  it('drops the have column', async () => {
    const { rows } = await old.query(
      `select 1 from information_schema.columns
       where table_name = 'pantry_checks' and column_name = 'have'`,
    );
    expect(rows).toHaveLength(0);
  });
});

describe('stock levels', () => {
  let db: PGlite;

  beforeAll(async () => {
    db = await createMigratedDb();
    for (const id of Object.values(ids)) await createAuthUser(db, id);
  }, 60_000);

  beforeEach(async () => {
    await db.exec(
      `truncate public.members, public.canonical_ingredients, public.pantry_checks cascade`,
    );
    await db.query(
      `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor')`,
      [ids.admin, ids.editor],
    );
    await db.query(`insert into public.canonical_ingredients (id, name) values ($1, 'cumin')`, [
      cumin,
    ]);
    await db.exec(`update public.household_settings set stock_mode = 'smart'`);
  });

  afterAll(async () => {
    await db.close();
  });

  const code = async (actor: Actor, sql: string, params: unknown[] = []): Promise<string> => {
    try {
      await queryAs(db, actor, sql, params);
      return 'ok';
    } catch (error) {
      return (error as { code: string }).code;
    }
  };
  const q = async (actor: Actor, sql: string): Promise<Row[]> =>
    (await queryAs<Row>(db, actor, sql)).rows;

  it.each([
    ['plenty', 'ok'],
    ['some', 'ok'],
    ['low', 'ok'],
    ['out', 'ok'],
    ['lots', INVALID_TEXT],
  ])('an editor answering %s: %s', async (level, expected) => {
    expect(
      await code(
        actors.editor,
        `insert into public.pantry_checks (canonical_ingredient_id, level) values ($1, $2)`,
        [cumin, level],
      ),
    ).toBe(expected);
  });

  it('refuses an answer with no level', async () => {
    expect(
      await code(
        actors.editor,
        `insert into public.pantry_checks (canonical_ingredient_id) values ($1)`,
        [cumin],
      ),
    ).toBe(NOT_NULL_VIOLATION);
  });

  describe('canonical_ingredients.stock_lasts', () => {
    it('defaults to normal', async () => {
      const rows = await q(actors.editor, 'select stock_lasts from public.canonical_ingredients');
      expect(rows[0]).toEqual({ stock_lasts: 'normal' });
    });

    it.each([
      ['an admin', actors.admin, 'fast'],
      ['an editor', actors.editor, 'slow'],
      ['a non-member', actors.outsider, 'normal'],
    ])('%s sets it: it becomes %s', async (_n, actor, expected) => {
      await queryAs(
        db,
        actor,
        `update public.canonical_ingredients set stock_lasts = '${expected === 'normal' ? 'fast' : expected}'`,
      ).catch(() => undefined);
      const { rows } = await db.query<{ stock_lasts: string }>(
        'select stock_lasts from public.canonical_ingredients',
      );
      expect(rows[0]!.stock_lasts).toBe(expected);
    });

    it('refuses a value that is not fast, normal, or slow', async () => {
      expect(
        await code(actors.editor, `update public.canonical_ingredients set stock_lasts = 'quick'`),
      ).toBe(INVALID_TEXT);
    });
  });

  describe('household_settings.stock_mode', () => {
    it('defaults to smart', async () => {
      const rows = await q(actors.editor, 'select stock_mode from public.household_settings');
      expect(rows[0]).toEqual({ stock_mode: 'smart' });
    });

    it.each([
      ['an admin', actors.admin, 'never'],
      ['an editor', actors.editor, 'always'],
      ['a non-member', actors.outsider, 'smart'],
    ])('%s sets it: it becomes %s', async (_n, actor, expected) => {
      await queryAs(
        db,
        actor,
        `update public.household_settings set stock_mode = '${expected === 'smart' ? 'never' : expected}'`,
      ).catch(() => undefined);
      const { rows } = await db.query<{ stock_mode: string }>(
        'select stock_mode from public.household_settings',
      );
      expect(rows[0]!.stock_mode).toBe(expected);
    });

    it('refuses a bad mode and null', async () => {
      expect(
        await code(actors.editor, `update public.household_settings set stock_mode = 'sometimes'`),
      ).toBe(INVALID_TEXT);
      expect(
        await code(actors.editor, `update public.household_settings set stock_mode = null`),
      ).toBe(NOT_NULL_VIOLATION);
    });

    it.each([
      ['anon', anon],
      ['service_role', service],
    ])('%s cannot change it', async (_n, actor) => {
      expect(await code(actor, `update public.household_settings set stock_mode = 'never'`)).toBe(
        INSUFFICIENT_PRIVILEGE,
      );
    });
  });
});
