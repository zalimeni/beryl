import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

// Progress of a background import (issue #522): who may write it, the
// counting rules, carrying on, and the stored post links.

const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  outsider: '00000000-0000-4000-8000-000000000000',
};
const actors = { admin: user(ids.admin), editor: user(ids.editor), outsider: user(ids.outsider) };
const run1 = '90000000-0000-4000-8000-000000000001';
const run2 = '90000000-0000-4000-8000-000000000002';
const link = (n: number) => `https://www.instagram.com/p/post${n}/`;

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of Object.values(ids)) await createAuthUser(db, id);
}, 60_000);

beforeEach(async () => {
  await db.exec('truncate public.members, public.recipes, public.import_runs cascade');
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor')`,
    [ids.admin, ids.editor],
  );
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

const START = 'select public.start_import_run($1, $2, $3, $4, $5, $6)';
const REPORT = 'select public.report_import_progress($1, $2, $3, $4, $5, $6)';
const start = (actor: Actor, run: string, total = 3, links: string[] | null = null, done = 0) =>
  code(actor, START, [run, links === null ? 'paprika' : 'instagram', total, done, null, links]);
const report = (actor: Actor, run: string, from: number, to: number, counts = [1, 1, 1]) =>
  code(actor, REPORT, [run, from, to, ...counts]);
const row = async (run: string) =>
  (
    await db.query<Record<string, unknown>>(
      `select state, done_count, saved_count, check_count, failed_count, pending_links
       from public.import_runs where id = $1`,
      [run],
    )
  ).rows[0];

describe('access', () => {
  const calls: [string, string, unknown[]][] = [
    ['start', START, [run1, 'paprika', 3, 0, null, null]],
    ['report', REPORT, [run1, 0, 1, 1, 0, 0]],
    ['stop', 'select public.stop_import_run($1)', [run1]],
  ];
  it.each(calls)('refuses %s from anon, service_role, and a non-member', async (_n, sql, args) => {
    expect(await code(anon, sql, args)).toBe('42501');
    expect(await code(service, sql, args)).toBe('42501');
    expect(await code(actors.outsider, sql, args)).toBe('42501');
  });

  it('gives no one a direct write', async () => {
    await start(actors.editor, run1);
    expect(await code(actors.editor, `update public.import_runs set state = 'done'`)).toBe('42501');
  });

  it('hides the progress from a non-member', async () => {
    await start(actors.editor, run1);
    const rows = await queryAs(db, actors.outsider, 'select state from public.import_runs');
    expect(rows.rows).toHaveLength(0);
  });

  it('leaves another member unable to move, stop, or carry on a run', async () => {
    await start(actors.editor, run1);
    await report(actors.admin, run1, 0, 2);
    await code(actors.admin, 'select public.stop_import_run($1)', [run1]);
    expect(await start(actors.admin, run1)).toBe('P0002');
    expect(await row(run1)).toMatchObject({ state: 'running', done_count: 0, saved_count: 0 });
  });
});

describe('progress', () => {
  it('adds the counts once, then finishes at the total', async () => {
    await start(actors.editor, run1);
    await report(actors.editor, run1, 0, 2);
    await report(actors.editor, run1, 0, 2);
    expect(await row(run1)).toMatchObject({ state: 'running', done_count: 2, saved_count: 1 });
    await report(actors.editor, run1, 2, 3);
    expect(await row(run1)).toMatchObject({
      state: 'done',
      done_count: 3,
      saved_count: 2,
      check_count: 2,
      failed_count: 2,
    });
  });

  it('ignores a batch that does not follow on', async () => {
    await start(actors.editor, run1);
    await report(actors.editor, run1, 1, 2);
    expect(await row(run1)).toMatchObject({ done_count: 0, saved_count: 0 });
  });

  it('carries on a stopped run from where it was', async () => {
    await start(actors.editor, run1);
    await report(actors.editor, run1, 0, 1);
    await code(actors.editor, 'select public.stop_import_run($1)', [run1]);
    expect((await row(run1))?.state).toBe('stopped');
    expect(await start(actors.editor, run1)).toBe('ok');
    expect(await row(run1)).toMatchObject({ state: 'running', done_count: 1, saved_count: 1 });
  });

  it.each([
    ['another total', 4],
    ['a finished run', 3],
  ])('does not carry on with %s', async (name, total) => {
    await start(actors.editor, run1);
    if (name === 'a finished run') await report(actors.editor, run1, 0, 3);
    expect(await start(actors.editor, run1, total)).toBe('P0002');
  });

  it('takes a later batch log under the same run', async () => {
    await start(actors.editor, run1);
    expect(
      await code(
        actors.editor,
        `select public.record_import_batch($1, 'paprika', null, '{}', '{}')`,
        [run1],
      ),
    ).toBe('ok');
  });
});

describe('stored post links', () => {
  const links = [link(1), link(2), link(3)];

  it('keeps them until the run finishes', async () => {
    expect(await start(actors.editor, run1, 3, links)).toBe('ok');
    expect((await row(run1))?.pending_links).toEqual(links);
    await report(actors.editor, run1, 0, 3);
    expect((await row(run1))?.pending_links).toBeNull();
  });

  it('drops the list of an older run when the same member starts another', async () => {
    await start(actors.editor, run1, 3, links);
    await start(actors.editor, run2, 3, links);
    expect((await row(run1))?.pending_links).toBeNull();
    expect((await row(run2))?.pending_links).toEqual(links);
  });

  it.each([
    ['another site', ['https://example.test/p/a/']],
    ['a query string', [`${link(1)}?igsh=x`]],
    ['a null', [null]],
  ])('refuses %s', async (_name, bad) => {
    expect(await code(actors.editor, START, [run1, 'instagram', 1, 0, null, bad])).toBe('22023');
  });
});
