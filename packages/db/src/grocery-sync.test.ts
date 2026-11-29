import { hashDeviceToken } from '@beryl/core';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

const INSUFFICIENT_PRIVILEGE = '42501';
const INVALID_AUTHORIZATION = '28000';
const CHECK_VIOLATION = '23514';
const NOT_NULL_VIOLATION = '23502';

// Fixed ids keep the fixtures readable. They are random, not real users.
const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  editor2: '00000000-0000-4000-8000-000000000009',
  outsider: '00000000-0000-4000-8000-000000000000',
  device: '70000000-0000-4000-8000-000000000001',
  revokedDevice: '70000000-0000-4000-8000-000000000002',
  editorDevice: '70000000-0000-4000-8000-000000000003',
  queued: '80000000-0000-4000-8000-000000000001',
  delivered: '80000000-0000-4000-8000-000000000002',
};

// Made-up tokens with the right shape. Not real tokens.
const TOKEN = `bgs_${'A'.repeat(43)}`;
const REVOKED_TOKEN = `bgs_${'B'.repeat(43)}`;
const UNKNOWN_TOKEN = `bgs_${'C'.repeat(43)}`;
const EDITOR_TOKEN = `bgs_${'D'.repeat(43)}`;
let hash: string;
let revokedHash: string;
let unknownHash: string;
let editorHash: string;

const actors = {
  admin: user(ids.admin),
  editor: user(ids.editor),
  editor2: user(ids.editor2),
  outsider: user(ids.outsider),
  anon,
  service,
} satisfies Record<string, Actor>;
type ActorName = keyof typeof actors;

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of [ids.admin, ids.editor, ids.editor2, ids.outsider]) {
    await createAuthUser(db, id);
  }
  hash = await hashDeviceToken(TOKEN);
  revokedHash = await hashDeviceToken(REVOKED_TOKEN);
  unknownHash = await hashDeviceToken(UNKNOWN_TOKEN);
  editorHash = await hashDeviceToken(EDITOR_TOKEN);
}, 60_000);

// Runs as the owner, which bypasses RLS.
beforeEach(async () => {
  await db.exec(`
    truncate public.members, public.grocery_devices, public.grocery_queue,
      public.grocery_purchases cascade;
  `);
  await db.query(
    `insert into public.members (user_id, role) values
       ($1, 'admin'), ($2, 'editor'), ($3, 'editor')`,
    [ids.admin, ids.editor, ids.editor2],
  );
  await db.query(
    `insert into public.grocery_devices (id, name, token_hash, created_by, purpose)
     values ($1, 'Test phone', $2, $5, 'sync'),
            ($3, 'Old phone', $4, $5, 'sync'),
            ($6, 'Editor phone', $7, $8, 'recipes')`,
    [
      ids.device,
      hash,
      ids.revokedDevice,
      revokedHash,
      ids.admin,
      ids.editorDevice,
      editorHash,
      ids.editor,
    ],
  );
  // Revoking deletes the row: the token is unknown from then on.
  await db.query(`delete from public.grocery_devices where id = $1`, [ids.revokedDevice]);
  await db.query(
    `insert into public.grocery_queue (id, title, created_at, status)
     values ($1, 'Rice', now() - interval '1 hour', 'pending'),
            ($2, 'Beans', now() - interval '2 hours', 'on_list')`,
    [ids.queued, ids.delivered],
  );
});

afterAll(async () => {
  await db.close();
});

type Outcome = { status: 'ok'; rows: number } | { status: 'error'; code: string };

async function attempt(actor: Actor, sql: string, params: unknown[] = []): Promise<Outcome> {
  try {
    const result = await queryAs(db, actor, sql, params);
    const rows = /^\s*select/i.test(sql) ? result.rows.length : (result.affectedRows ?? 0);
    return { status: 'ok', rows };
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error) {
      return { status: 'error', code: String((error as { code: unknown }).code) };
    }
    throw error;
  }
}

const ok = (rows: number): Outcome => ({ status: 'ok', rows });
const denied: Outcome = { status: 'error', code: INSUFFICIENT_PRIVILEGE };
const NO_PURPOSE: Outcome = { status: 'error', code: NOT_NULL_VIOLATION };

async function scalar<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<{ v: T }>(sql, params);
  return rows[0]!.v;
}

// ---------------------------------------------------------------------
// Shape
// ---------------------------------------------------------------------

const TABLES = ['grocery_devices', 'grocery_queue', 'grocery_purchases'];

describe('grocery tables', () => {
  it.each(TABLES)('%s has row-level security on', async (table) => {
    expect(
      await scalar<boolean>(`select relrowsecurity as v from pg_class where oid = $1::regclass`, [
        `public.${table}`,
      ]),
    ).toBe(true);
  });

  it.each(['anon', 'service_role'])('%s has no right on any grocery table', async (role) => {
    for (const table of TABLES) {
      const any = await scalar<boolean>(
        `select has_table_privilege($1, $2, 'select, insert, update, delete, truncate, references, trigger')
             or has_any_column_privilege($1, $2, 'select, insert, update, references') as v`,
        [role, `public.${table}`],
      );
      expect(any, table).toBe(false);
    }
  });

  it.each(TABLES)('signed-in users cannot truncate %s', async (table) => {
    expect(await attempt(actors.admin, `truncate public.${table}`)).toEqual(denied);
  });

  it.each([
    [
      'blank name',
      `insert into public.grocery_devices (name, token_hash, purpose) values (' ', $1, 'sync')`,
    ],
    [
      'long name',
      `insert into public.grocery_devices (name, token_hash, purpose) values (repeat('a', 61), $1, 'sync')`,
    ],
    [
      'hash not hex',
      `insert into public.grocery_devices (name, token_hash, purpose) values ('x', upper($1), 'sync')`,
    ],
    [
      'short hash',
      `insert into public.grocery_devices (name, token_hash, purpose) values ('x', left($1, 63), 'sync')`,
    ],
  ])('grocery_devices rejects a %s', async (_name, sql) => {
    await expect(db.query(sql, [unknownHash])).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it.each([
    ['blank', `' '`],
    ['too long', `repeat('a', 201)`],
  ])('grocery_queue rejects a %s title', async (_name, title) => {
    await expect(
      db.query(`insert into public.grocery_queue (title) values (${title})`),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });
});

// ---------------------------------------------------------------------
// Policies
// ---------------------------------------------------------------------

type Access = Record<ActorName, Outcome>;

const readers = (rows: number): Access => ({
  admin: ok(rows),
  editor: ok(rows),
  editor2: ok(rows),
  outsider: ok(0),
  anon: denied,
  service: denied,
});

const policyCases: [string, string, Access][] = [
  [
    'read devices (an editor sees only their own)',
    'select id, name, last_used_at from public.grocery_devices',
    {
      admin: ok(2),
      editor: ok(1),
      editor2: ok(0),
      outsider: ok(0),
      anon: denied,
      service: denied,
    },
  ],
  [
    'read device purposes',
    'select id, purpose from public.grocery_devices',
    {
      admin: ok(2),
      editor: ok(1),
      editor2: ok(0),
      outsider: ok(0),
      anon: denied,
      service: denied,
    },
  ],
  [
    'read a token hash',
    'select token_hash from public.grocery_devices',
    {
      admin: denied,
      editor: denied,
      editor2: denied,
      outsider: denied,
      anon: denied,
      service: denied,
    },
  ],
  [
    'issue a sync device',
    `insert into public.grocery_devices (name, token_hash, purpose) values ('New phone', '${'d'.repeat(64)}', 'sync')`,
    {
      admin: ok(1),
      editor: ok(1),
      editor2: ok(1),
      outsider: denied,
      anon: denied,
      service: denied,
    },
  ],
  [
    'issue a recipes device',
    `insert into public.grocery_devices (name, token_hash, purpose) values ('New phone', '${'d'.repeat(64)}', 'recipes')`,
    {
      admin: ok(1),
      editor: ok(1),
      editor2: ok(1),
      outsider: denied,
      anon: denied,
      service: denied,
    },
  ],
  [
    'issue a device with no purpose',
    `insert into public.grocery_devices (name, token_hash) values ('New phone', '${'d'.repeat(64)}')`,
    {
      admin: NO_PURPOSE,
      editor: NO_PURPOSE,
      editor2: NO_PURPOSE,
      outsider: denied,
      anon: denied,
      service: denied,
    },
  ],
  [
    'issue a device as another member (editor)',
    `insert into public.grocery_devices (name, token_hash, purpose, created_by) values ('New phone', '${'d'.repeat(64)}', 'sync', '${ids.editor}')`,
    {
      admin: denied,
      editor: denied,
      editor2: denied,
      outsider: denied,
      anon: denied,
      service: denied,
    },
  ],
  [
    'issue a device as another member (admin)',
    `insert into public.grocery_devices (name, token_hash, purpose, created_by) values ('New phone', '${'d'.repeat(64)}', 'sync', '${ids.admin}')`,
    {
      admin: denied,
      editor: denied,
      editor2: denied,
      outsider: denied,
      anon: denied,
      service: denied,
    },
  ],
  [
    'change a device purpose',
    `update public.grocery_devices set purpose = 'recipes'`,
    {
      admin: denied,
      editor: denied,
      editor2: denied,
      outsider: denied,
      anon: denied,
      service: denied,
    },
  ],
  [
    'revoke (delete) an admin device',
    `delete from public.grocery_devices where id = '${ids.device}'`,
    {
      admin: ok(1),
      editor: ok(0),
      editor2: ok(0),
      outsider: ok(0),
      anon: denied,
      service: denied,
    },
  ],
  [
    'revoke (delete) the editor device',
    `delete from public.grocery_devices where id = '${ids.editorDevice}'`,
    {
      admin: ok(1),
      editor: ok(1),
      editor2: ok(0),
      outsider: ok(0),
      anon: denied,
      service: denied,
    },
  ],
  [
    'rename the editor device',
    `update public.grocery_devices set name = 'Renamed' where id = '${ids.editorDevice}'`,
    {
      admin: ok(1),
      editor: ok(1),
      editor2: ok(0),
      outsider: ok(0),
      anon: denied,
      service: denied,
    },
  ],
  [
    'change a token hash',
    `update public.grocery_devices set token_hash = '${'e'.repeat(64)}'`,
    {
      admin: denied,
      editor: denied,
      editor2: denied,
      outsider: denied,
      anon: denied,
      service: denied,
    },
  ],
  [
    'delete every device (revoke; an editor reaches only their own)',
    'delete from public.grocery_devices',
    {
      admin: ok(2),
      editor: ok(1),
      editor2: ok(0),
      outsider: ok(0),
      anon: denied,
      service: denied,
    },
  ],
  ['read the queue', 'select id, title, status from public.grocery_queue', readers(2)],
  [
    'queue an item',
    `insert into public.grocery_queue (title) values ('Lentils')`,
    {
      // #295: only grocery_queue_send writes a line, so nobody inserts.
      admin: denied,
      editor: denied,
      editor2: denied,
      outsider: denied,
      anon: denied,
      service: denied,
    },
  ],
  [
    'remove queue items (only the pending one goes)',
    'delete from public.grocery_queue',
    {
      admin: ok(1),
      editor: ok(1),
      editor2: ok(1),
      outsider: ok(0),
      anon: denied,
      service: denied,
    },
  ],
  ['read purchases', 'select title from public.grocery_purchases', readers(1)],
  [
    'write purchases',
    'delete from public.grocery_purchases',
    {
      admin: denied,
      editor: denied,
      editor2: denied,
      outsider: denied,
      anon: denied,
      service: denied,
    },
  ],
];

const policyMatrix = policyCases.flatMap(([action, sql, access]) =>
  (Object.keys(access) as ActorName[]).map((name) => ({
    action,
    sql,
    name,
    expected: access[name],
  })),
);

describe('grocery policies', () => {
  beforeEach(async () => {
    await db.exec(`
      insert into public.grocery_purchases (item_key, title, completed_at, completed_at_source)
        values ('t:milk', 'Milk', now(), 'observed');
    `);
  });

  it.each(policyMatrix)('$name: $action', async ({ sql, name, expected }) => {
    const outcome = await attempt(actors[name], sql);
    // An RLS check failure on insert is 42501 too, so compare codes only.
    expect(outcome).toEqual(expected);
  });

  it('has no revoked_at column, and no keep-revoked trigger', async () => {
    const cols = await db.query(
      `select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'grocery_devices' and column_name = 'revoked_at'`,
    );
    expect(cols.rows).toEqual([]);
    const fns = await db.query(
      `select 1 from pg_proc where proname = 'grocery_devices_keep_revoked'`,
    );
    expect(fns.rows).toEqual([]);
  });

  it('keeps queue and purchase rows, with no device, when a device is deleted', async () => {
    await db.query(`update public.grocery_queue set claimed_device_id = $1 where id = $2`, [
      ids.device,
      ids.delivered,
    ]);
    await db.query(
      `insert into public.grocery_purchases (item_key, title, completed_at, completed_at_source, device_id)
       values ('rice', 'Rice', now(), 'reminders', $1)`,
      [ids.device],
    );
    expect(
      await attempt(actors.admin, `delete from public.grocery_devices where id = '${ids.device}'`),
    ).toEqual(ok(1));
    const queue = await db.query(
      `select title, claimed_device_id from public.grocery_queue where id = $1`,
      [ids.delivered],
    );
    expect(queue.rows).toEqual([{ title: 'Beans', claimed_device_id: null }]);
    const purchases = await db.query(
      `select title, device_id from public.grocery_purchases order by title`,
    );
    expect(purchases.rows).toEqual([
      { title: 'Milk', device_id: null },
      { title: 'Rice', device_id: null },
    ]);
  });
});

// ---------------------------------------------------------------------
// Functions: who can run them
// ---------------------------------------------------------------------

describe('grocery function privileges', () => {
  it.each<[string, Partial<Record<ActorName, boolean>>]>([
    ['grocery_sync_pull_v2(text, integer)', { service: true }],
    ['grocery_sync_push_v2(text, text, jsonb, jsonb)', { service: true }],
    ['grocery_sync_device(text)', {}],
    ['grocery_last_sync()', { admin: true }],
  ])('%s', async (signature, allowed) => {
    const roles: Record<string, boolean> = {
      anon: false,
      authenticated: allowed.admin ?? false,
      service_role: allowed.service ?? false,
      public: false,
    };
    for (const [role, expected] of Object.entries(roles)) {
      const can =
        role === 'public'
          ? await scalar<boolean>(
              `select exists (
                 select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                 where p.oid = $1::regprocedure and a.grantee = 0 and a.privilege_type = 'EXECUTE'
               ) as v`,
              [`public.${signature}`],
            )
          : await scalar<boolean>(`select has_function_privilege($1, $2, 'execute') as v`, [
              role,
              `public.${signature}`,
            ]);
      expect(can, `${role} on ${signature}`).toBe(expected);
    }
  });

  it.each(['admin', 'anon'] as const)('%s cannot pull or push', async (name) => {
    expect(await attempt(actors[name], `select public.grocery_sync_pull_v2($1)`, [hash])).toEqual(
      denied,
    );
    expect(await attempt(actors[name], ACK_ONLY, [hash])).toEqual(denied);
  });
});

// ---------------------------------------------------------------------
// Token checks
// ---------------------------------------------------------------------

const ACK_ONLY = `select public.grocery_sync_push_v2($1, 'Groceries', null, '[]'::jsonb)`;

const badHashes: [string, () => string | null][] = [
  ['unknown', () => unknownHash],
  ['revoked', () => revokedHash],
  ['malformed', () => 'not-a-hash'],
  ['uppercase', () => hash.toUpperCase()],
  ['null', () => null],
];

const refused: Outcome = { status: 'error', code: INVALID_AUTHORIZATION };

async function pull(): Promise<{ items: { id: string; title: string }[]; more: boolean }> {
  const { rows } = await queryAs<{ v: { items: { id: string; title: string }[]; more: boolean } }>(
    db,
    service,
    `select public.grocery_sync_pull_v2($1) as v`,
    [hash],
  );
  return rows[0]!.v;
}

async function ackOnly(): Promise<void> {
  await queryAs(db, service, ACK_ONLY, [hash]);
}

async function queueState() {
  const queue = await db.query(
    `select id, status::text as status, claimed_device_id from public.grocery_queue order by id`,
  );
  const purchases = await db.query(`select item_key from public.grocery_purchases`);
  return { queue: queue.rows, purchases: purchases.rows };
}

describe('the device token check', () => {
  it.each(badHashes)('refuses a %s hash on pull and push alike', async (_name, bad) => {
    expect(await attempt(service, `select public.grocery_sync_pull_v2($1)`, [bad()])).toEqual(
      refused,
    );
    expect(await attempt(service, ACK_ONLY, [bad()])).toEqual(refused);
  });

  it('changes nothing when the token is refused', async () => {
    const before = await queueState();
    await attempt(service, `select public.grocery_sync_pull_v2($1)`, [revokedHash]);
    await attempt(service, ACK_ONLY, [revokedHash]);
    expect(await queueState()).toEqual(before);
  });
});

// ---------------------------------------------------------------------
// grocery_last_sync
// ---------------------------------------------------------------------

describe('grocery_last_sync', () => {
  it.each<[ActorName, boolean]>([
    ['admin', true],
    ['editor', true],
    ['editor2', true],
    ['outsider', false],
  ])('%s sees the times: %s', async (name, sees) => {
    await pull();
    await ackOnly();
    const { rows } = await queryAs<{ pulled: boolean; pushed: boolean }>(
      db,
      actors[name],
      `select last_pull_at is not null as pulled, last_push_at is not null as pushed
       from public.grocery_last_sync()`,
    );
    expect(rows).toEqual([{ pulled: sees, pushed: sees }]);
  });

  it('is denied to anon', async () => {
    expect(await attempt(anon, 'select * from public.grocery_last_sync()')).toEqual(denied);
  });
});

// ---------------------------------------------------------------------
// Device purpose
// ---------------------------------------------------------------------

describe('device purpose', () => {
  it.each([['grocery_devices_cap_role()'], ['grocery_device_effective_role(uuid)']])(
    'drops %s',
    async (signature) => {
      expect(
        await scalar<string | null>('select to_regprocedure($1)::text as v', [
          `public.${signature}`,
        ]),
      ).toBeNull();
    },
  );

  it('drops grocery_devices.role', async () => {
    expect(
      await scalar<number>(
        `select count(*)::int as v from information_schema.columns
         where table_schema = 'public' and table_name = 'grocery_devices' and column_name = 'role'`,
      ),
    ).toBe(0);
  });

  it('records the editor as the issuer of a device they add', async () => {
    await queryAs(
      db,
      actors.editor2,
      `insert into public.grocery_devices (name, token_hash, purpose) values ('New phone', $1, 'sync')`,
      [unknownHash],
    );
    expect(
      await scalar<string>(
        'select created_by::text as v from public.grocery_devices where token_hash = $1',
        [unknownHash],
      ),
    ).toBe(ids.editor2);
  });

  it('refuses a recipes device on pull and push, like an unknown token', async () => {
    expect(await attempt(service, 'select public.grocery_sync_pull_v2($1)', [editorHash])).toEqual(
      refused,
    );
    expect(await attempt(service, ACK_ONLY, [editorHash])).toEqual(refused);
  });

  it('refuses a sync device once its issuer is removed, like an unknown token', async () => {
    expect(await attempt(service, 'select public.grocery_sync_pull_v2($1)', [hash])).toEqual(ok(1));
    await db.query(`update public.members set role = 'admin' where user_id = $1`, [ids.editor]);
    await db.query('delete from public.members where user_id = $1', [ids.admin]);
    expect(await attempt(service, 'select public.grocery_sync_pull_v2($1)', [hash])).toEqual(
      refused,
    );
    expect(await attempt(service, ACK_ONLY, [hash])).toEqual(refused);
  });

  it('refuses a sync device whose issuer was deleted', async () => {
    await db.query('update public.grocery_devices set created_by = null where id = $1', [
      ids.device,
    ]);
    expect(await attempt(service, 'select public.grocery_sync_pull_v2($1)', [hash])).toEqual(
      refused,
    );
  });
});
