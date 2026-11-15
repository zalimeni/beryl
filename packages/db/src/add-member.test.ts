import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

const INSUFFICIENT_PRIVILEGE = '42501';
const RAISE_EXCEPTION = 'P0001';
const INVALID_PARAMETER = '22023';
const UNIQUE_VIOLATION = '23505';
const CHECK_VIOLATION = '23514';

const NOT_ADMIN = 'only admins can add members';
const NO_ACCOUNT = 'no account has that email';
const NOT_CONFIRMED = 'that account has not confirmed its email';
const ANONYMOUS = 'anonymous accounts cannot be members';
const AMBIGUOUS = 'more than one account has that email';
const ALREADY_MEMBER = 'that account is already a member';

const FN = 'public.add_member_by_email(text, public.member_role, text)';
const CALL = 'select public.add_member_by_email($1, $2::public.member_role, $3) as id';

// Fixed ids and example.com emails keep the fixtures readable. They are
// not real people.
const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  groceries: '00000000-0000-4000-8000-000000000009',
  outsider: '00000000-0000-4000-8000-000000000000',
  guest: '00000000-0000-4000-8000-0000000000a0',
  candidate: '30000000-0000-4000-8000-000000000001',
  unconfirmed: '30000000-0000-4000-8000-000000000002',
  anonymous: '30000000-0000-4000-8000-000000000003',
  deleted: '30000000-0000-4000-8000-000000000004',
  twinA: '30000000-0000-4000-8000-000000000005',
  twinB: '30000000-0000-4000-8000-000000000006',
};

const emails = {
  admin: 'admin@example.com',
  editor: 'editor@example.com',
  groceries: 'groceries@example.com',
  outsider: 'outsider@example.com',
  candidate: 'candidate@example.com',
  unconfirmed: 'unconfirmed@example.com',
  anonymous: 'anonymous@example.com',
  deleted: 'deleted@example.com',
  twin: 'twin@example.com',
  unknown: 'nobody@example.com',
};

const actors = {
  admin: user(ids.admin),
  editor: user(ids.editor),
  groceries: user(ids.groceries),
  outsider: user(ids.outsider),
  // An anonymous sign-in gets the `authenticated` role in Supabase.
  guest: user(ids.guest, { isAnonymous: true }),
};

type Outcome =
  | { readonly status: 'ok'; readonly id: string }
  | { readonly status: 'error'; readonly code: string; readonly message: string };

function isDbError(error: unknown): error is { code: string; message: string } {
  return typeof error === 'object' && error !== null && 'code' in error;
}

async function addMember(
  actor: Actor,
  email: string | null,
  role: string | null,
  displayName: string | null = null,
): Promise<Outcome> {
  try {
    const { rows } = await queryAs<{ id: string }>(db, actor, CALL, [email, role, displayName]);
    return { status: 'ok', id: rows[0]!.id };
  } catch (error) {
    if (isDbError(error)) {
      return { status: 'error', code: error.code, message: error.message };
    }
    throw error;
  }
}

const failed = (code: string, message: string) => ({ status: 'error', code, message });

async function memberRows(): Promise<
  { user_id: string; role: string; display_name: string | null }[]
> {
  const { rows } = await db.query<{ user_id: string; role: string; display_name: string | null }>(
    'select user_id, role, display_name from public.members order by user_id',
  );
  return rows;
}

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const name of ['admin', 'editor', 'groceries', 'outsider', 'candidate'] as const) {
    await createAuthUser(db, ids[name], { email: emails[name] });
  }
  await createAuthUser(db, ids.guest, { isAnonymous: true });
  await createAuthUser(db, ids.unconfirmed, { email: emails.unconfirmed, confirmed: false });
  await createAuthUser(db, ids.anonymous, { email: emails.anonymous, isAnonymous: true });
  await createAuthUser(db, ids.deleted, { email: emails.deleted, deleted: true });
  // The platform allows a repeated email only for SSO users. The shim has
  // no unique index, so two rows can share one.
  await createAuthUser(db, ids.twinA, { email: emails.twin });
  await createAuthUser(db, ids.twinB, { email: 'Twin@Example.com' });
}, 60_000);

// Runs as the owner, which bypasses RLS. Truncate skips the last-admin
// trigger, which is what a reset needs.
beforeEach(async () => {
  await db.exec('truncate public.members');
  await db.query(
    `insert into public.members (user_id, role) values
       ($1, 'admin'), ($2, 'editor'), ($3, 'groceries')`,
    [ids.admin, ids.editor, ids.groceries],
  );
});

afterAll(async () => {
  await db.close();
});

describe('add_member_by_email() as admin', () => {
  it.each(['admin', 'editor', 'groceries'])('add a confirmed account as %s', async (role) => {
    const result = await addMember(actors.admin, emails.candidate, role, 'New Person');
    expect(result).toEqual({ status: 'ok', id: ids.candidate });
    const { rows } = await db.query(
      'select role, display_name from public.members where user_id = $1',
      [ids.candidate],
    );
    expect(rows).toEqual([{ role, display_name: 'New Person' }]);
  });

  it.each(['  Candidate@EXAMPLE.com ', 'CANDIDATE@example.com', '\tcandidate@example.com\n'])(
    'match %j ignoring case and surrounding space',
    async (email) => {
      expect(await addMember(actors.admin, email, 'editor')).toEqual({
        status: 'ok',
        id: ids.candidate,
      });
    },
  );

  it.each([
    [null, null],
    ['', null],
    ['   ', null],
    ['  Trimmed Name  ', 'Trimmed Name'],
  ])('store display name %j as %j', async (given, stored) => {
    await addMember(actors.admin, emails.candidate, 'editor', given);
    const { rows } = await db.query<{ display_name: string | null }>(
      'select display_name from public.members where user_id = $1',
      [ids.candidate],
    );
    expect(rows).toEqual([{ display_name: stored }]);
  });

  it('reject a display name over 80 characters', async () => {
    expect(await addMember(actors.admin, emails.candidate, 'editor', 'x'.repeat(81))).toMatchObject(
      { status: 'error', code: CHECK_VIOLATION },
    );
  });

  it.each([
    ['an unknown email', emails.unknown, NO_ACCOUNT],
    ['a deleted account', emails.deleted, NO_ACCOUNT],
    ['an unconfirmed email', emails.unconfirmed, NOT_CONFIRMED],
    ['an anonymous account', emails.anonymous, ANONYMOUS],
    ['an email two accounts share', emails.twin, AMBIGUOUS],
    ['a pattern', '%@example.com', NO_ACCOUNT],
    ['a quoted string', "x' or '1'='1", NO_ACCOUNT],
  ])('refuse %s with a clear error', async (_name, email, message) => {
    const before = await memberRows();
    expect(await addMember(actors.admin, email, 'editor')).toEqual(
      failed(RAISE_EXCEPTION, message),
    );
    expect(await memberRows()).toEqual(before);
  });

  it.each([null, '', '   '])('refuse an empty email %j', async (email) => {
    expect(await addMember(actors.admin, email, 'editor')).toEqual(
      failed(INVALID_PARAMETER, 'enter an email address'),
    );
  });

  it('refuse a missing role', async () => {
    expect(await addMember(actors.admin, emails.candidate, null)).toEqual(
      failed(INVALID_PARAMETER, 'choose a role'),
    );
  });

  it('refuse an account that is already a member', async () => {
    expect(await addMember(actors.admin, emails.candidate, 'editor')).toMatchObject({
      status: 'ok',
    });
    expect(await addMember(actors.admin, emails.candidate, 'editor')).toEqual(
      failed(UNIQUE_VIOLATION, ALREADY_MEMBER),
    );
  });

  // `on conflict do nothing` means the function never updates a row, so it
  // cannot change a role or trip the last-admin guard.
  it.each([
    ['admin', 'admin', 'editor'],
    ['admin', 'admin', 'groceries'],
    ['editor', 'editor', 'admin'],
    ['groceries', 'groceries', 'admin'],
  ] as const)("never change an existing member's role (%s to %s)", async (name, _from, to) => {
    const before = await memberRows();
    expect(await addMember(actors.admin, emails[name], to, 'Renamed')).toEqual(
      failed(UNIQUE_VIOLATION, ALREADY_MEMBER),
    );
    expect(await memberRows()).toEqual(before);
  });

  it('let the new member act on their role at once', async () => {
    await addMember(actors.admin, emails.outsider, 'editor');
    const { rows } = await queryAs<{ role: string }>(
      db,
      actors.outsider,
      'select public.current_member_role() as role',
    );
    expect(rows).toEqual([{ role: 'editor' }]);
  });
});

describe('add_member_by_email() as anyone else', () => {
  const probes = [
    emails.candidate,
    emails.unknown,
    emails.unconfirmed,
    emails.anonymous,
    emails.twin,
    emails.editor,
    '',
    null,
  ];

  it.each(['editor', 'groceries', 'outsider', 'guest'] as const)(
    'give %s one permission error whatever the email',
    async (name) => {
      const before = await memberRows();
      for (const email of probes) {
        for (const role of ['admin', 'editor', null]) {
          expect(await addMember(actors[name], email, role)).toEqual(
            failed(INSUFFICIENT_PRIVILEGE, NOT_ADMIN),
          );
        }
      }
      expect(await memberRows()).toEqual(before);
    },
  );

  it('stop a non-member adding themselves', async () => {
    expect(await addMember(actors.outsider, emails.outsider, 'admin')).toEqual(
      failed(INSUFFICIENT_PRIVILEGE, NOT_ADMIN),
    );
  });

  it('stop an editor promoting themselves', async () => {
    expect(await addMember(actors.editor, emails.editor, 'admin')).toEqual(
      failed(INSUFFICIENT_PRIVILEGE, NOT_ADMIN),
    );
  });

  it('give anon one error whatever the email', async () => {
    const outcomes = new Set<string>();
    for (const email of probes) {
      const result = await addMember(anon, email, 'editor');
      expect(result).toMatchObject({ status: 'error', code: INSUFFICIENT_PRIVILEGE });
      outcomes.add(JSON.stringify(result));
    }
    expect(outcomes.size).toBe(1);
  });

  it('cannot be called by service_role', async () => {
    expect(await addMember(service, emails.candidate, 'editor')).toMatchObject({
      status: 'error',
      code: INSUFFICIENT_PRIVILEGE,
    });
  });

  it('refuse a request with no user, such as the SQL editor', async () => {
    await expect(db.query(CALL, [emails.candidate, 'editor', null])).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
      message: NOT_ADMIN,
    });
  });

  it('refuse a removed admin', async () => {
    await db.query(`insert into public.members (user_id, role) values ($1, 'admin')`, [
      ids.outsider,
    ]);
    await db.query('delete from public.members where user_id = $1', [ids.admin]);
    expect(await addMember(actors.admin, emails.candidate, 'editor')).toEqual(
      failed(INSUFFICIENT_PRIVILEGE, NOT_ADMIN),
    );
  });
});

describe('add_member_by_email() privileges', () => {
  it('grant execute to authenticated only', async () => {
    const { rows } = await db.query<{ role: string; allowed: boolean }>(
      `select r as role, has_function_privilege(r, $1, 'execute') as allowed
       from unnest(array['public', 'anon', 'authenticated', 'service_role']) as r order by r`,
      [FN],
    );
    expect(rows).toEqual([
      { role: 'anon', allowed: false },
      { role: 'authenticated', allowed: true },
      { role: 'public', allowed: false },
      { role: 'service_role', allowed: false },
    ]);
  });

  it('is security definer with an empty search_path', async () => {
    const { rows } = await db.query<{ definer: boolean; config: string[] }>(
      'select prosecdef as definer, proconfig as config from pg_proc where oid = $1::regprocedure',
      [FN],
    );
    expect(rows).toEqual([{ definer: true, config: ['search_path=""'] }]);
  });
});
