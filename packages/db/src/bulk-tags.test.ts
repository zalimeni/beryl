import { randomUUID } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

// set_recipes_tag(): one tag on many recipes, from select mode (issue #534).

const adminId = '00000000-0000-4000-8000-00000000000a';
const editorId = '00000000-0000-4000-8000-00000000000e';
const outsiderId = '00000000-0000-4000-8000-000000000000';
const admin = user(adminId);
const editor = user(editorId);
const one = '10000000-0000-4000-8000-000000000001';
const two = '10000000-0000-4000-8000-000000000002';
const full = '10000000-0000-4000-8000-000000000003';
const twenty = Array.from({ length: 20 }, (_, n) => `t${n}`);
const OLD = '2026-10-01T00:00:00.000Z';

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of [adminId, editorId, outsiderId]) await createAuthUser(db, id);
}, 60_000);

beforeEach(async () => {
  await db.exec('truncate public.members, public.recipes cascade');
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor')`,
    [adminId, editorId],
  );
  await db.query(
    `insert into public.recipes (id, title, tags, courses, reviewed_at, updated_at)
     values ($1, 'One', '{soup}', '{main}', null, $4),
            ($2, 'Two', '{bad title}', '{}', $4, $4),
            ($3, 'Full', $5, '{}', null, $4)`,
    [one, two, full, OLD, twenty],
  );
});

afterAll(async () => {
  await db.close();
});

async function setTag(actor: Actor, ids: unknown, tag: string | null, present: boolean | null) {
  const { rows } = await queryAs<{ changed: number }>(
    db,
    actor,
    'select public.set_recipes_tag($1::uuid[], $2::text, $3::boolean) as changed',
    [ids, tag, present],
  );
  return rows[0]!.changed;
}

async function recipes() {
  const { rows } = await db.query<{
    id: string;
    tags: string[];
    courses: string;
    reviewed_at: Date | null;
    updated_at: Date;
  }>('select id, tags, courses::text, reviewed_at, updated_at from public.recipes order by id');
  return rows.map((row) => ({
    id: row.id,
    tags: row.tags,
    courses: row.courses,
    reviewed: row.reviewed_at?.toISOString() ?? null,
    edited: row.updated_at.toISOString() !== OLD,
  }));
}

const untouched = [
  { id: one, tags: ['soup'], courses: '{main}', reviewed: null, edited: false },
  { id: two, tags: ['bad title'], courses: '{}', reviewed: OLD, edited: false },
  { id: full, tags: twenty, courses: '{}', reviewed: null, edited: false },
];

describe('set_recipes_tag()', () => {
  it.each([
    ['admin', admin],
    ['editor', editor],
  ])('lets %s add a tag, keeping the rest', async (_name, actor) => {
    expect(await setTag(actor, [one, two], 'bad title', true)).toBe(1);
    expect(await recipes()).toEqual([
      { ...untouched[0], tags: ['soup', 'bad title'], edited: true },
      untouched[1],
      untouched[2],
    ]);
  });

  it('removes one tag and keeps the others', async () => {
    await setTag(editor, [one], 'bad title', true);
    expect(await setTag(editor, [one, two, full], 'bad title', false)).toBe(2);
    const after = await recipes();
    expect(after.map((row) => row.tags)).toEqual([['soup'], [], twenty]);
    expect(after.map((row) => row.reviewed)).toEqual([null, OLD, null]);
    expect(after.map((row) => row.courses)).toEqual(['{main}', '{}', '{}']);
  });

  it('adds nothing when one recipe already has 20 tags', async () => {
    await expect(setTag(editor, [one, full], 'new', true)).rejects.toMatchObject({
      code: '23514',
    });
    expect(await recipes()).toEqual(untouched);
  });

  it('allows a tag that a full recipe already has', async () => {
    expect(await setTag(editor, [one, full], 't0', true)).toBe(1);
  });

  it('changes nothing for a signed-in non-member', async () => {
    expect(await setTag(user(outsiderId), [one, two], 'new', true)).toBe(0);
    expect(await setTag(user(outsiderId), [full], 'new', true)).toBe(0);
    expect(await recipes()).toEqual(untouched);
  });

  it.each([
    ['anon', anon],
    ['service_role', service],
  ])('cannot be called by %s', async (_name, actor) => {
    await expect(setTag(actor, [one], 'new', true)).rejects.toMatchObject({ code: '42501' });
  });

  it('counts a repeated id once and skips a missing one', async () => {
    expect(await setTag(editor, [one, one, randomUUID()], 'new', true)).toBe(1);
  });

  it('allows 200 ids', async () => {
    const many = [one, ...Array.from({ length: 199 }, () => randomUUID())];
    expect(await setTag(editor, many, 'new', true)).toBe(1);
  });

  it.each([
    ['a null list', null, 'new', true],
    ['an empty list', [], 'new', true],
    ['a null id', [one, null], 'new', true],
    ['a nested list', [[one], [two]], 'new', true],
    ['201 ids', Array.from({ length: 201 }, () => randomUUID()), 'new', true],
    ['a null tag', [one], null, true],
    ['an empty tag', [one], '', true],
    ['a tag with a capital', [one], 'Soup', true],
    ['a tag with a comma', [one], 'a,b', true],
    ['a tag with a space at the end', [one], 'a ', false],
    ['a tag of 41 characters', [one], 'a'.repeat(41), true],
    ['no direction', [one], 'new', null],
  ])('refuses %s', async (_name, ids, tag, present) => {
    await expect(setTag(admin, ids, tag, present)).rejects.toMatchObject({ code: '22023' });
    expect(await recipes()).toEqual(untouched);
  });

  it('grants execute to authenticated only', async () => {
    const { rows } = await db.query<{ role: string; allowed: boolean }>(
      `select r as role,
         has_function_privilege(r, 'public.set_recipes_tag(uuid[], text, boolean)', 'execute') as allowed
       from unnest(array['anon', 'authenticated', 'service_role']) as r order by r`,
    );
    expect(rows).toEqual([
      { role: 'anon', allowed: false },
      { role: 'authenticated', allowed: true },
      { role: 'service_role', allowed: false },
    ]);
  });
});
