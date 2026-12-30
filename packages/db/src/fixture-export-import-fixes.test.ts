import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user } from './rls';

// Tests for 20261129203000_fixture_export_import_fixes.sql (#470): the export
// role reads the corrections of import_fixes feedback through one view, and
// reads nothing else of feedback.

const INSUFFICIENT_PRIVILEGE = '42501';
const sender = '00000000-0000-4000-8000-00000000000a';
const recipeOpen = '10000000-0000-4000-8000-000000000001';
const recipePrivate = '10000000-0000-4000-8000-000000000002';
const VIEW = 'fixture_export_api.fixture_export_import_fixes';
const correction = (text: string, createdAt = '2026-11-20T10:15:30.123+00:00') => ({
  kind: 'fixed_reading',
  original_text: text,
  parser_version: '9',
  parsed: { quantity: 2 },
  corrected: { quantity: 4 },
  flag_reasons: ['unmatched-item'],
  created_at: createdAt,
  recipe_id: 'secret-recipe-id',
});

let db: PGlite;

async function asExporter(sql: string): Promise<{ rows?: unknown[]; code?: string }> {
  try {
    const rows = await db.transaction(async (tx) => {
      await tx.query(
        `select set_config('role', 'fixture_export', true), set_config('request.jwt.claims', '', true)`,
      );
      const result = await tx.query(sql);
      await tx.rollback();
      return result.rows;
    });
    return { rows: rows ?? [] };
  } catch (error) {
    return { code: (error as { code: string }).code };
  }
}

beforeAll(async () => {
  db = await createMigratedDb();
  await createAuthUser(db, sender);
}, 60_000);

type Seed = {
  body?: string;
  kind?: string;
  recipe?: string | null;
  status?: string;
  payload?: unknown;
};

async function share({
  body = 'note',
  kind = 'import_fixes',
  recipe = recipeOpen,
  status = 'new',
  payload = { corrections: [correction('2 cups flour')], source: { content: 'private page' } },
}: Seed = {}): Promise<void> {
  await db.query(
    `insert into public.feedback (page_path, body, kind, recipe_id, payload, created_by)
     values ('/a', $1, $2::public.feedback_kind, $3, $4::jsonb, $5)`,
    [body, kind, recipe, JSON.stringify(payload), sender],
  );
  if (status !== 'new')
    await db.query('update public.feedback set status = $1::public.feedback_status', [status]);
}

const viewRows = async () =>
  (await db.query<Record<string, unknown>>(`select * from ${VIEW}`)).rows;

beforeEach(async () => {
  await db.exec('truncate public.members, public.feedback, public.recipes cascade');
  await db.query(`insert into public.members (user_id, role) values ($1, 'admin')`, [sender]);
  await db.query(
    `insert into public.recipes (id, title, exclude_from_fixtures)
     values ($1, 'Open', false), ($2, 'Private', true)`,
    [recipeOpen, recipePrivate],
  );
});

afterAll(async () => {
  await db.close();
});

describe('fixture_export_api.fixture_export_import_fixes', () => {
  it('is readable by fixture_export', async () => {
    await share();
    expect((await asExporter(`select * from ${VIEW}`)).rows).toHaveLength(1);
  });

  it('shows only import_fixes rows', async () => {
    await share();
    await share({ kind: 'import_problem' });
    await db.query(`insert into public.feedback (page_path, body) values ('/c', 'just a thought')`);
    expect(await viewRows()).toHaveLength(1);
  });

  it('has only the correction keys and two days, nothing of the row or the payload', async () => {
    await share({ body: 'secret note' });
    const rows = await viewRows();
    expect(Object.keys(rows[0] as object)).toEqual([
      'original_text',
      'parsed',
      'corrected',
      'kind',
      'parser_version',
      'flag_reasons',
      'created_on',
      'shared_on',
    ]);
    expect(JSON.stringify(rows)).not.toMatch(/secret note|private page|secret-recipe-id/);
  });

  it('cuts the correction time to a day', async () => {
    await share();
    const [row] = await viewRows();
    expect(row?.created_on).toBe('2026-11-20');
    expect(String(row?.created_on)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('leaves out the text of a line marked not an ingredient, shared before the mark', async () => {
    await share({
      payload: { corrections: [correction('Recipe by A Cook'), correction('2 cups flour')] },
    });
    const line = '50000000-0000-4000-8000-000000000001';
    await db.query(
      `insert into public.recipe_ingredients (id, recipe_id, position, original_text)
       values ($1, $2, 0, 'Recipe by A Cook')`,
      [line, recipeOpen],
    );
    await db.query(
      `insert into public.parse_corrections (recipe_ingredient_id, parser_version, parsed, kind)
       values ($1, '1', '{}'::jsonb, 'reported_wrong')`,
      [line],
    );
    await db.query(
      `update public.recipe_ingredients set kind = 'text', needs_review = false where id = $1`,
      [line],
    );
    expect((await viewRows()).map((r) => r.original_text)).toEqual(['2 cups flour']);
  });

  it('gives nothing for feedback with no recipe', async () => {
    await share({ recipe: null });
    expect(await viewRows()).toHaveLength(0);
  });

  it('gives nothing for dismissed feedback, and the rest when it comes back', async () => {
    await share({ status: 'dismissed' });
    expect(await viewRows()).toHaveLength(0);
    await db.query(`update public.feedback set status = 'triaged'`);
    expect(await viewRows()).toHaveLength(1);
  });

  it('gives nothing for a recipe that stays out of shared test data, even set later', async () => {
    await share({ recipe: recipePrivate });
    expect(await viewRows()).toHaveLength(0);
    await share();
    expect(await viewRows()).toHaveLength(1);
    await db.query(`update public.recipes set exclude_from_fixtures = true where id = $1`, [
      recipeOpen,
    ]);
    expect(await viewRows()).toHaveLength(0);
  });

  it.each([
    ['not an array', { corrections: { a: 1 } }],
    ['missing', {}],
    ['scalars only', { corrections: [1, 'x', null] }],
  ])('gives nothing, and does not fail, when corrections are %s', async (_name, payload) => {
    await share({ payload });
    expect(await viewRows()).toHaveLength(0);
  });

  it('cannot read feedback or recipes directly', async () => {
    await share();
    for (const sql of [
      'select id from public.feedback',
      'select payload from public.feedback',
      'select id from public.recipes',
    ]) {
      expect(await asExporter(sql), sql).toEqual({ code: INSUFFICIENT_PRIVILEGE });
    }
  });

  it.each([
    ['anon', anon],
    ['authenticated', user(sender)],
    ['service_role', service],
  ])('%s cannot read the view', async (_name, actor) => {
    await expect(queryAs(db, actor, `select * from ${VIEW}`)).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
  });

  it('is not in public, and no API role can use its schema', async () => {
    const { rows } = await db.query<{ role: string; usage: boolean }>(
      `select r as role, has_schema_privilege(r, 'fixture_export_api', 'usage') as usage
       from unnest(array['anon', 'authenticated', 'service_role', 'fixture_export']) r`,
    );
    expect(Object.fromEntries(rows.map((r) => [r.role, r.usage]))).toEqual({
      anon: false,
      authenticated: false,
      service_role: false,
      fixture_export: true,
    });
    const inPublic = await db.query(
      `select 1 from pg_class where relname = 'fixture_export_import_fixes' and relnamespace = 'public'::regnamespace`,
    );
    expect(inPublic.rows).toHaveLength(0);
  });
});
