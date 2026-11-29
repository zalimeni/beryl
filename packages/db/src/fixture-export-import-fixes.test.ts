import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user } from './rls';

// Tests for 20261129203000_fixture_export_import_fixes.sql (#470): the export
// role reads the corrections of import_fixes feedback through one view, and
// reads nothing else of feedback.

const INSUFFICIENT_PRIVILEGE = '42501';
const sender = '00000000-0000-4000-8000-00000000000a';
const corrections = [{ kind: 'fixed_reading', original_text: '2 cups flour' }];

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

beforeEach(async () => {
  await db.exec('truncate public.members, public.feedback cascade');
  await db.query(`insert into public.members (user_id, role) values ($1, 'admin')`, [sender]);
  await db.query(
    `insert into public.feedback (page_path, body, kind, payload, created_by) values
       ('/a', 'secret note', 'import_fixes', $1::jsonb, $2),
       ('/b', 'a problem', 'import_problem', $1::jsonb, $2),
       ('/c', 'just a thought', 'general', null, $2)`,
    [JSON.stringify({ corrections, source: { content: 'private page text' } }), sender],
  );
});

afterAll(async () => {
  await db.close();
});

describe('fixture_export_import_fixes', () => {
  it('is readable by fixture_export and shows only import_fixes rows', async () => {
    const result = await asExporter('select * from public.fixture_export_import_fixes');
    expect(result.rows).toHaveLength(1);
  });

  it('has only the corrections and the day, and no other part of the payload', async () => {
    const { rows } = await db.query<Record<string, unknown>>(
      'select * from public.fixture_export_import_fixes',
    );
    expect(Object.keys(rows[0] as object)).toEqual(['corrections', 'day']);
    expect(rows[0]?.corrections).toEqual(corrections);
    expect(JSON.stringify(rows)).not.toMatch(/secret note|private page text/);
  });

  it('cannot read feedback directly', async () => {
    expect(await asExporter('select id from public.feedback')).toEqual({
      code: INSUFFICIENT_PRIVILEGE,
    });
    expect(await asExporter('select payload from public.feedback')).toEqual({
      code: INSUFFICIENT_PRIVILEGE,
    });
  });

  it.each([
    ['anon', anon],
    ['authenticated', user(sender)],
    ['service_role', service],
  ])('%s cannot read the view', async (_name, actor) => {
    await expect(
      queryAs(db, actor, 'select * from public.fixture_export_import_fixes'),
    ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
  });
});
