import { hashDeviceToken, prepareSnapshot } from '@beryl/core';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

const INSUFFICIENT_PRIVILEGE = '42501';
const INVALID_AUTHORIZATION = '28000';
const INVALID_PARAMETER = '22023';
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

const NOW = new Date('2026-11-15T12:00:00Z');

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
    truncate public.members, public.grocery_devices, public.grocery_list_items,
      public.grocery_queue, public.grocery_purchases cascade;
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
  // The v1 functions know nothing of `status`, so a line they deliver keeps
  // status 'pending'. The seed sets the delivered row to 'on_list' by hand,
  // as the v2 functions will. See 'keeps status pending on a v1 delivery'.
  await db.query(
    `insert into public.grocery_queue (id, title, created_at, delivered_at, delivered_device_id, status)
     values ($1, 'Rice', now() - interval '1 hour', null, null, 'pending'),
            ($2, 'Beans', now() - interval '2 hours', now(), $3, 'on_list')`,
    [ids.queued, ids.delivered, ids.device],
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

const TABLES = ['grocery_devices', 'grocery_list_items', 'grocery_queue', 'grocery_purchases'];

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
  ['read the queue', 'select id, title, delivered_at from public.grocery_queue', readers(2)],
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
    'queue an item as delivered',
    `insert into public.grocery_queue (title, delivered_at) values ('Lentils', now())`,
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
    'mark a queue item delivered',
    'update public.grocery_queue set delivered_at = now()',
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
  ['read the mirror', 'select title from public.grocery_list_items', readers(1)],
  [
    'write the mirror',
    `insert into public.grocery_list_items (item_key, title, title_norm) values ('t:x', 'x', 'x')`,
    {
      admin: denied,
      editor: denied,
      editor2: denied,
      outsider: denied,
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
      insert into public.grocery_list_items (item_key, title, title_norm) values ('t:milk', 'Milk', 'milk');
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
    await db.query(
      `insert into public.grocery_purchases (item_key, title, completed_at, completed_at_source, device_id)
       values ('rice', 'Rice', now(), 'reminders', $1)`,
      [ids.device],
    );
    expect(
      await attempt(actors.admin, `delete from public.grocery_devices where id = '${ids.device}'`),
    ).toEqual(ok(1));
    const queue = await db.query(
      `select title, delivered_device_id from public.grocery_queue where id = $1`,
      [ids.delivered],
    );
    expect(queue.rows).toEqual([{ title: 'Beans', delivered_device_id: null }]);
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
    ['grocery_sync_pull(text, integer)', { service: true }],
    ['grocery_sync_push(text, jsonb, uuid[])', { service: true }],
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
    expect(await attempt(actors[name], `select public.grocery_sync_pull($1)`, [hash])).toEqual(
      denied,
    );
    expect(
      await attempt(actors[name], `select public.grocery_sync_push($1, '[]')`, [hash]),
    ).toEqual(denied);
  });
});

// ---------------------------------------------------------------------
// Token checks
// ---------------------------------------------------------------------

const badHashes: [string, () => string | null][] = [
  ['unknown', () => unknownHash],
  ['revoked', () => revokedHash],
  ['malformed', () => 'not-a-hash'],
  ['uppercase', () => hash.toUpperCase()],
  ['null', () => null],
];

describe('the device token check', () => {
  it.each(badHashes)('refuses a %s hash on pull and push alike', async (_name, bad) => {
    expect(await attempt(service, `select public.grocery_sync_pull($1)`, [bad()])).toEqual({
      status: 'error',
      code: INVALID_AUTHORIZATION,
    });
    expect(await attempt(service, `select public.grocery_sync_push($1, '[]')`, [bad()])).toEqual({
      status: 'error',
      code: INVALID_AUTHORIZATION,
    });
  });

  it('changes nothing when the token is refused', async () => {
    const before = await dump();
    await attempt(service, `select public.grocery_sync_push($1, $2::jsonb, $3::uuid[])`, [
      revokedHash,
      JSON.stringify(entries([{ title: 'Milk' }])),
      [ids.queued],
    ]);
    expect(await dump()).toEqual(before);
  });

  it('records the last use of a device', async () => {
    await pull();
    const after = await db.query<{ used: boolean; pulled: boolean; pushed: boolean }>(
      `select last_used_at is not null as used, last_pull_at is not null as pulled,
              last_push_at is not null as pushed
       from public.grocery_devices where id = $1`,
      [ids.device],
    );
    expect(after.rows[0]).toEqual({ used: true, pulled: true, pushed: false });
    await push([]);
    expect(
      await scalar<boolean>(
        `select last_push_at is not null as v from public.grocery_devices where id = $1`,
        [ids.device],
      ),
    ).toBe(true);
  });
});

// ---------------------------------------------------------------------
// Pull
// ---------------------------------------------------------------------

async function pull(
  max?: number,
): Promise<{ items: { id: string; title: string }[]; more: boolean }> {
  const { rows } = await queryAs<{ v: { items: { id: string; title: string }[]; more: boolean } }>(
    db,
    service,
    max === undefined
      ? `select public.grocery_sync_pull($1) as v`
      : `select public.grocery_sync_pull($1, $2) as v`,
    max === undefined ? [hash] : [hash, max],
  );
  return rows[0]!.v;
}

describe('grocery_sync_pull', () => {
  it('returns pending items only, oldest first, and changes no queue item', async () => {
    await db.exec(`insert into public.grocery_queue (title) values ('Oats')`);
    expect(await pull()).toEqual({
      items: [
        { id: ids.queued, title: 'Rice' },
        { id: expect.any(String), title: 'Oats' },
      ],
      more: false,
    });
    expect(await pull()).toMatchObject({ more: false });
    expect(
      await scalar<number>(
        `select count(*)::int as v from public.grocery_queue where delivered_at is null`,
      ),
    ).toBe(2);
  });

  it.each([
    [1, 1, true],
    [2, 2, false],
    [0, 1, true],
    [1000, 2, false],
  ])('with max %i returns %i items, more %s', async (max, count, more) => {
    await db.exec(`insert into public.grocery_queue (title) values ('Oats')`);
    const result = await pull(max);
    expect(result.items).toHaveLength(count);
    expect(result.more).toBe(more);
  });
});

// ---------------------------------------------------------------------
// Push: the snapshot diff
// ---------------------------------------------------------------------

interface Counts {
  added: number;
  reopened: number;
  renamed: number;
  removed: number;
  bought: number;
  delivered: number;
  open: number;
  completed: number;
}

const zero: Counts = {
  added: 0,
  reopened: 0,
  renamed: 0,
  removed: 0,
  bought: 0,
  delivered: 0,
  open: 0,
  completed: 0,
};

function entries(items: unknown[]) {
  return prepareSnapshot(items, NOW).entries;
}

async function push(items: unknown[], delivered: string[] = []): Promise<Counts> {
  const { rows } = await queryAs<{ v: Counts }>(
    db,
    service,
    `select public.grocery_sync_push($1, $2::jsonb, $3::uuid[]) as v`,
    [hash, JSON.stringify(entries(items)), delivered],
  );
  return rows[0]!.v;
}

/** Everything a push may change, with each row's version (xmin). */
async function dump() {
  const list = await db.query(
    `select xmin::text as version, item_key, title, title_norm, notes, completed, completed_at,
            updated_at
     from public.grocery_list_items order by item_key`,
  );
  const purchases = await db.query(
    `select item_key, title, completed_at, completed_at_source from public.grocery_purchases
     order by item_key, completed_at`,
  );
  const queue = await db.query(
    `select id, delivered_at, delivered_device_id from public.grocery_queue order by id`,
  );
  return { list: list.rows, purchases: purchases.rows, queue: queue.rows };
}

async function mirror() {
  const { rows } = await db.query<{ title: string; completed: boolean }>(
    `select title, completed from public.grocery_list_items order by title`,
  );
  return rows;
}

const D1 = '2026-11-14T09:00:00Z';
const D2 = '2026-11-15T08:00:00Z';

interface Scenario {
  name: string;
  before: unknown[][];
  snapshot: unknown[];
  counts: Partial<Counts>;
  list: { title: string; completed: boolean }[];
  purchases: number;
}

const scenarios: Scenario[] = [
  {
    name: 'empty list on first sync',
    before: [],
    snapshot: [],
    counts: {},
    list: [],
    purchases: 0,
  },
  {
    name: 'add',
    before: [[]],
    snapshot: [{ title: 'Milk' }],
    counts: { added: 1, open: 1 },
    list: [{ title: 'Milk', completed: false }],
    purchases: 0,
  },
  {
    name: 'complete, with a completion date',
    before: [[{ title: 'Milk' }]],
    snapshot: [{ title: 'Milk', completed: true, completedAt: D1 }],
    counts: { bought: 1, completed: 1 },
    list: [{ title: 'Milk', completed: true }],
    purchases: 1,
  },
  {
    name: 'complete, with no completion date',
    before: [[{ title: 'Milk' }]],
    snapshot: [{ title: 'Milk', completed: true }],
    counts: { bought: 1, completed: 1 },
    list: [{ title: 'Milk', completed: true }],
    purchases: 1,
  },
  {
    name: 'added and completed between syncs, with a date',
    before: [[]],
    snapshot: [{ title: 'Milk', completed: true, completedAt: D1 }],
    counts: { bought: 1, completed: 1 },
    list: [{ title: 'Milk', completed: true }],
    purchases: 1,
  },
  {
    name: 'added and completed between syncs, with no date (not seen as bought)',
    before: [[]],
    snapshot: [{ title: 'Milk', completed: true }],
    counts: { completed: 1 },
    list: [{ title: 'Milk', completed: true }],
    purchases: 0,
  },
  {
    name: 're-add: a completed item is opened again',
    before: [[{ title: 'Milk' }], [{ title: 'Milk', completed: true, completedAt: D1 }]],
    snapshot: [{ title: 'Milk' }],
    counts: { reopened: 1, open: 1 },
    list: [{ title: 'Milk', completed: false }],
    purchases: 1,
  },
  {
    name: 're-add: a new copy next to the completed one',
    before: [[{ title: 'Milk' }], [{ title: 'Milk', completed: true, completedAt: D1 }]],
    snapshot: [{ title: 'Milk', completed: true, completedAt: D1 }, { title: 'milk' }],
    counts: { reopened: 1, open: 1 },
    list: [{ title: 'milk', completed: false }],
    purchases: 1,
  },
  {
    name: 're-add, then bought again',
    before: [
      [{ title: 'Milk' }],
      [{ title: 'Milk', completed: true, completedAt: D1 }],
      [{ title: 'Milk', completed: true, completedAt: D1 }, { title: 'Milk' }],
    ],
    snapshot: [
      { title: 'Milk', completed: true, completedAt: D1 },
      { title: 'Milk', completed: true, completedAt: D2 },
    ],
    counts: { bought: 1, completed: 1 },
    list: [{ title: 'Milk', completed: true }],
    purchases: 2,
  },
  {
    name: 'rename, with a Reminders id',
    before: [[{ title: 'Milk', id: 'R-1' }]],
    snapshot: [{ title: 'Oat milk', id: 'R-1' }],
    counts: { renamed: 1, open: 1 },
    list: [{ title: 'Oat milk', completed: false }],
    purchases: 0,
  },
  {
    name: 'rename, with no id (seen as a remove and an add)',
    before: [[{ title: 'Milk' }]],
    snapshot: [{ title: 'Oat milk' }],
    counts: { added: 1, removed: 1, open: 1 },
    list: [{ title: 'Oat milk', completed: false }],
    purchases: 0,
  },
  {
    name: 'case and whitespace change',
    before: [[{ title: 'milk' }]],
    snapshot: [{ title: '  MILK ' }],
    counts: { open: 1 },
    list: [{ title: 'MILK', completed: false }],
    purchases: 0,
  },
  {
    name: 'duplicate titles are one item',
    before: [[]],
    snapshot: [{ title: 'Eggs' }, { title: 'eggs' }, { title: 'Bread' }],
    counts: { added: 2, open: 2 },
    list: [
      { title: 'Bread', completed: false },
      { title: 'Eggs', completed: false },
    ],
    purchases: 0,
  },
  {
    name: 'duplicate titles with different ids stay apart',
    before: [[]],
    snapshot: [
      { title: 'Eggs', id: 'R-1' },
      { title: 'Eggs', id: 'R-2' },
    ],
    counts: { added: 2, open: 2 },
    list: [
      { title: 'Eggs', completed: false },
      { title: 'Eggs', completed: false },
    ],
    purchases: 0,
  },
  {
    name: 'removed from the list',
    before: [[{ title: 'Milk' }, { title: 'Eggs' }]],
    snapshot: [{ title: 'Eggs' }],
    counts: { removed: 1, open: 1 },
    list: [{ title: 'Eggs', completed: false }],
    purchases: 0,
  },
  {
    name: 'list emptied',
    before: [[{ title: 'Milk' }, { title: 'Eggs', completed: true, completedAt: D1 }]],
    snapshot: [],
    counts: { removed: 2 },
    list: [],
    purchases: 1,
  },
];

describe('grocery_sync_push', () => {
  it.each(scenarios)('$name', async ({ before, snapshot, counts, list, purchases }) => {
    for (const earlier of before) await push(earlier);
    expect(await push(snapshot)).toEqual({ ...zero, ...counts });
    expect(await mirror()).toEqual(list);
    expect(await scalar<number>(`select count(*)::int as v from public.grocery_purchases`)).toBe(
      purchases,
    );
  });

  it.each(scenarios)('repeating the snapshot of "$name" changes nothing', async (scenario) => {
    for (const earlier of scenario.before) await push(earlier);
    await push(scenario.snapshot);
    const before = await dump();
    const counts = await push(scenario.snapshot);
    expect(counts).toEqual({
      ...zero,
      open: scenario.list.filter((item) => !item.completed).length,
      completed: scenario.list.filter((item) => item.completed).length,
    });
    expect(await dump()).toEqual(before);
  });

  it('records where each purchase date came from', async () => {
    await push([{ title: 'Milk' }, { title: 'Eggs' }]);
    await push([
      { title: 'Milk', completed: true, completedAt: D1 },
      { title: 'Eggs', completed: true },
    ]);
    const { rows } = await db.query(
      `select title, completed_at_source as source, device_id::text as device,
              completed_at = $1::timestamptz as on_date
       from public.grocery_purchases order by title`,
      [D1],
    );
    expect(rows).toEqual([
      { title: 'Eggs', source: 'observed', device: ids.device, on_date: false },
      { title: 'Milk', source: 'reminders', device: ids.device, on_date: true },
    ]);
  });

  it('acknowledges delivered queue items once, and ignores unknown ids', async () => {
    const unknown = '80000000-0000-4000-8000-0000000000ff';
    const first = await push([{ title: 'Rice' }], [ids.queued, ids.delivered, unknown]);
    expect(first.delivered).toBe(1);
    const row = await db.query(
      `select delivered_at is not null as done, delivered_device_id::text as device
       from public.grocery_queue where id = $1`,
      [ids.queued],
    );
    expect(row.rows[0]).toEqual({ done: true, device: ids.device });
    expect((await push([{ title: 'Rice' }], [ids.queued])).delivered).toBe(0);
    expect((await pull()).items).toEqual([]);
  });

  // Accepted until #300 removes v1: the v1 push sets delivered_at but not
  // status, so the line stays 'pending' and the delete policy (which checks
  // status, not delivered_at) lets an editor delete it.
  it('keeps status pending on a v1 delivery, so an editor can delete the line', async () => {
    await push([{ title: 'Rice' }], [ids.queued]);
    expect(
      await scalar<string>(`select status::text as v from public.grocery_queue where id = $1`, [
        ids.queued,
      ]),
    ).toBe('pending');
    const result = await queryAs(
      db,
      actors.editor,
      `delete from public.grocery_queue where id = $1`,
      [ids.queued],
    );
    expect(result.affectedRows).toBe(1);
  });

  it.each<[string, unknown]>([
    ['not an array', { key: 't:milk' }],
    ['a bad key', [{ key: 'milk', title: 'Milk', norm: 'milk', completed: false }]],
    ['a blank title', [{ key: 't:milk', title: ' ', norm: 'milk', completed: false }]],
    ['a long title', [{ key: 't:milk', title: 'a'.repeat(201), norm: 'milk', completed: false }]],
    ['no norm', [{ key: 't:milk', title: 'Milk', completed: false }]],
    [
      'a repeated key',
      [
        { key: 't:milk', title: 'Milk', norm: 'milk', completed: false },
        { key: 't:milk', title: 'milk', norm: 'milk', completed: true },
      ],
    ],
    [
      'too many entries',
      Array.from({ length: 501 }, (_, i) => ({
        key: `t:${i}`,
        title: String(i),
        norm: String(i),
        completed: false,
      })),
    ],
  ])('refuses a snapshot with %s, and changes nothing', async (_name, raw) => {
    await push([{ title: 'Milk' }]);
    const before = await dump();
    expect(
      await attempt(service, `select public.grocery_sync_push($1, $2::jsonb)`, [
        hash,
        JSON.stringify(raw),
      ]),
    ).toEqual({ status: 'error', code: INVALID_PARAMETER });
    expect(await dump()).toEqual(before);
  });

  it('refuses more than 100 delivered ids', async () => {
    const many = Array.from({ length: 101 }, () => ids.queued);
    expect(
      await attempt(service, `select public.grocery_sync_push($1, '[]', $2::uuid[])`, [hash, many]),
    ).toEqual({ status: 'error', code: INVALID_PARAMETER });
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
    await push([]);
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
    const refused = { status: 'error', code: INVALID_AUTHORIZATION };
    expect(await attempt(service, 'select public.grocery_sync_pull($1)', [editorHash])).toEqual(
      refused,
    );
    expect(
      await attempt(service, `select public.grocery_sync_push($1, '[]')`, [editorHash]),
    ).toEqual(refused);
  });

  it('refuses a sync device once its issuer is removed, like an unknown token', async () => {
    expect(await attempt(service, 'select public.grocery_sync_pull($1)', [hash])).toEqual(ok(1));
    await db.query(`update public.members set role = 'admin' where user_id = $1`, [ids.editor]);
    await db.query('delete from public.members where user_id = $1', [ids.admin]);
    const refused = { status: 'error', code: INVALID_AUTHORIZATION };
    expect(await attempt(service, 'select public.grocery_sync_pull($1)', [hash])).toEqual(refused);
    expect(await attempt(service, `select public.grocery_sync_push($1, '[]')`, [hash])).toEqual(
      refused,
    );
  });

  it('refuses a sync device whose issuer was deleted', async () => {
    await db.query('update public.grocery_devices set created_by = null where id = $1', [
      ids.device,
    ]);
    expect(await attempt(service, 'select public.grocery_sync_pull($1)', [hash])).toEqual({
      status: 'error',
      code: INVALID_AUTHORIZATION,
    });
  });
});
