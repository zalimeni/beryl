import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

// Tests for 20261129060000_feedback.sql (issue #339): who may send, read, and
// triage feedback, and that the database sets the columns a person must not.

const INSUFFICIENT_PRIVILEGE = '42501';
const CHECK_VIOLATION = '23514';

const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  editor2: '00000000-0000-4000-8000-0000000000e2',
  outsider: '00000000-0000-4000-8000-000000000000',
};

const actors = {
  admin: user(ids.admin),
  editor: user(ids.editor),
  editor2: user(ids.editor2),
  outsider: user(ids.outsider),
};

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of Object.values(ids)) await createAuthUser(db, id);
}, 60_000);

beforeEach(async () => {
  // A test deletes a user, so make sure every user exists.
  for (const id of Object.values(ids)) {
    await db.query('insert into auth.users (id) values ($1) on conflict do nothing', [id]);
  }
  await db.exec('truncate public.members, public.feedback cascade');
  await db.query(
    `insert into public.members (user_id, role)
     values ($1, 'admin'), ($2, 'editor'), ($3, 'editor')`,
    [ids.admin, ids.editor, ids.editor2],
  );
});

afterAll(async () => {
  await db.close();
});

type Row = Record<string, unknown>;
const q = async (actor: Actor, sql: string, params: unknown[] = []): Promise<Row[]> =>
  (await queryAs<Row>(db, actor, sql, params)).rows;
const code = async (actor: Actor, sql: string, params: unknown[] = []): Promise<string> => {
  try {
    await queryAs(db, actor, sql, params);
    return 'ok';
  } catch (error) {
    return (error as { code: string }).code;
  }
};
const send = (actor: Actor, body = 'The button is hard to find', path = '/plan') =>
  code(actor, `insert into public.feedback (page_path, body, app_version) values ($1, $2, 'abc')`, [
    path,
    body,
  ]);

describe('sending feedback', () => {
  it.each([
    ['admin', 'ok'],
    ['editor', 'ok'],
    ['outsider', INSUFFICIENT_PRIVILEGE],
  ] as const)('%s: %s', async (name, expected) => {
    // A non-member is stopped by the row policy, which reports 42501 too.
    expect(await send(actors[name])).toBe(expected);
  });

  it.each([
    ['anon', anon],
    ['service_role', service],
  ] as const)('refuses %s', async (_name, actor) => {
    expect(await send(actor)).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it('sets created_by, created_at, and status itself', async () => {
    await send(actors.editor);
    const [row] = await q(actors.admin, 'select * from public.feedback');
    expect(row).toMatchObject({ created_by: ids.editor, status: 'new', issue_number: null });
    expect(row!.created_at).toBeInstanceOf(Date);
  });

  it.each([
    ['created_by', `'${ids.admin}'`],
    ['created_at', `'2020-01-01'`],
    ['status', `'dismissed'`],
    ['issue_number', '5'],
    ['id', `gen_random_uuid()`],
  ])('does not let a person write %s', async (column, value) => {
    expect(
      await code(
        actors.editor,
        `insert into public.feedback (page_path, body, ${column}) values ('/plan', 'hi', ${value})`,
      ),
    ).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it.each([
    ['empty', '', CHECK_VIOLATION],
    ['blank', '   \n', CHECK_VIOLATION],
    ['4000 characters', 'a'.repeat(4000), 'ok'],
    ['4001 characters', 'a'.repeat(4001), CHECK_VIOLATION],
  ])('body %s: %s', async (_name, body, expected) => {
    expect(await send(actors.editor, body)).toBe(expected);
  });

  it.each([
    ['/recipes', 'ok'],
    ['recipes', CHECK_VIOLATION],
    ['', CHECK_VIOLATION],
    [`/${'a'.repeat(200)}`, CHECK_VIOLATION],
  ])('page path %j: %s', async (path, expected) => {
    expect(await send(actors.editor, 'hi', path)).toBe(expected);
  });
});

describe('reading feedback', () => {
  beforeEach(async () => {
    await send(actors.editor, 'from editor');
    await send(actors.editor2, 'from editor two');
    await send(actors.admin, 'from admin');
  });

  it.each([
    ['admin', 3],
    ['editor', 1],
    ['editor2', 1],
    ['outsider', 0],
  ] as const)('%s sees %s row', async (name, count) => {
    expect(await q(actors[name], 'select * from public.feedback')).toHaveLength(count);
  });

  it('shows an editor only their own text', async () => {
    const rows = await q(actors.editor, 'select body from public.feedback');
    expect(rows).toEqual([{ body: 'from editor' }]);
  });

  it.each([
    ['anon', anon],
    ['service_role', service],
  ] as const)('refuses %s', async (_name, actor) => {
    expect(await code(actor, 'select * from public.feedback')).toBe(INSUFFICIENT_PRIVILEGE);
  });
});

describe('triage', () => {
  beforeEach(async () => {
    await send(actors.editor, 'from editor');
  });

  it('lets an admin set the status and the issue number', async () => {
    const rows = await q(
      actors.admin,
      `update public.feedback set status = 'triaged', issue_number = 12 returning status, issue_number`,
    );
    expect(rows).toEqual([{ status: 'triaged', issue_number: 12 }]);
  });

  it('refuses an issue number of zero', async () => {
    expect(await code(actors.admin, 'update public.feedback set issue_number = 0')).toBe(
      CHECK_VIOLATION,
    );
  });

  it.each(['editor', 'outsider'] as const)('changes nothing for %s', async (name) => {
    // The column grant allows the update; the policy hides every row from it.
    const rows = await q(
      actors[name],
      `update public.feedback set status = 'dismissed' returning id`,
    ).catch(() => []);
    expect(rows).toHaveLength(0);
    const [row] = await q(actors.admin, 'select status from public.feedback');
    expect(row).toEqual({ status: 'new' });
  });

  it.each(['body', 'page_path', 'created_by', 'created_at'])(
    'does not let an admin change %s',
    async (column) => {
      const value =
        column === 'created_at' ? `'2020-01-01'` : column === 'created_by' ? 'null' : `'/x'`;
      expect(await code(actors.admin, `update public.feedback set ${column} = ${value}`)).toBe(
        INSUFFICIENT_PRIVILEGE,
      );
    },
  );

  it.each(['admin', 'editor'] as const)('lets nobody delete (%s)', async (name) => {
    expect(await code(actors[name], 'delete from public.feedback')).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it('keeps a row when its author is deleted, with created_by null', async () => {
    await db.query('delete from public.members where user_id = $1', [ids.editor]);
    await db.query('delete from auth.users where id = $1', [ids.editor]);
    const [row] = await q(actors.admin, 'select created_by from public.feedback');
    expect(row).toEqual({ created_by: null });
  });
});

describe('import feedback (20261129130000_feedback_imports.sql)', () => {
  const recipe = '00000000-0000-4000-8000-0000000000f1';
  const missing = '00000000-0000-4000-8000-0000000000f2';

  beforeEach(async () => {
    await db.query(
      `insert into public.recipes (id, title, steps) values ($1, 'Fixture recipe', '{Beat.}')
       on conflict do nothing`,
      [recipe],
    );
  });

  const sendImport = (actor: Actor, kind: string, recipeId: string | null, payload: unknown) =>
    code(
      actor,
      `insert into public.feedback (page_path, body, kind, recipe_id, payload)
       values ('/recipes', 'notes', $1::public.feedback_kind, $2, $3::jsonb)`,
      [kind, recipeId, payload === null ? null : JSON.stringify(payload)],
    );

  it.each(['import_problem', 'import_fixes'])(
    'lets an editor send %s about a recipe',
    async (k) => {
      expect(await sendImport(actors.editor, k, recipe, { source: 'text' })).toBe('ok');
      const [row] = await q(actors.admin, 'select kind, recipe_id, payload from public.feedback');
      expect(row).toEqual({ kind: k, recipe_id: recipe, payload: { source: 'text' } });
    },
  );

  it('allows an import problem with no recipe', async () => {
    expect(await sendImport(actors.editor, 'import_problem', null, { failed: [] })).toBe('ok');
  });

  it('defaults to general', async () => {
    await send(actors.editor);
    const [row] = await q(actors.admin, 'select kind, recipe_id, payload from public.feedback');
    expect(row).toEqual({ kind: 'general', recipe_id: null, payload: null });
  });

  it('refuses a recipe that does not exist', async () => {
    expect(await sendImport(actors.editor, 'import_problem', missing, {})).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
  });

  it('refuses a non-member, even with a real recipe', async () => {
    expect(await sendImport(actors.outsider, 'import_problem', recipe, {})).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
  });

  it.each([
    ['general with a recipe', 'general', recipe, null],
    ['general with a payload', 'general', null, {}],
    ['a payload that is not an object', 'import_problem', null, ['x']],
  ])('refuses %s', async (_name, kind, recipeId, payload) => {
    expect(await sendImport(actors.editor, kind, recipeId, payload)).toBe(CHECK_VIOLATION);
  });

  it.each([
    ['under the cap', 150000, 'ok'],
    ['over the cap', 200001, CHECK_VIOLATION],
  ])('payload size %s', async (_name, size, expected) => {
    const payload = { text: 'a'.repeat(size - 11) };
    expect(await sendImport(actors.editor, 'import_problem', null, payload)).toBe(expected);
  });

  it('does not let a person write status or issue_number with the new columns', async () => {
    expect(
      await code(
        actors.editor,
        `insert into public.feedback (page_path, body, kind, status) values ('/a', 'b', 'import_problem', 'triaged')`,
      ),
    ).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it('keeps the feedback, with recipe_id null, when the recipe is deleted', async () => {
    await sendImport(actors.editor, 'import_fixes', recipe, { a: 1 });
    await db.query('delete from public.recipes where id = $1', [recipe]);
    const [row] = await q(actors.admin, 'select recipe_id, payload from public.feedback');
    expect(row).toEqual({ recipe_id: null, payload: { a: 1 } });
  });
});
